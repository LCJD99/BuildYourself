import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { GoalDraftError, getEnabledGoal, listEnabledGoals, type GoalV2 } from './goal-drafts-v2';
import { openDatabase } from './store';
import { currentUserId } from './user-context';
import { proposeWeeklyPlan, type WeeklyPlanAction, type WeeklyPlanAgentResult } from './weekly-plan-agent';

export type V2WeeklyPlan = {
  id: string;
  weekStart: string;
  revision: number;
  activeRevision: number | null;
  status: 'draft' | 'confirmed' | 'superseded';
  actions: WeeklyPlanAction[];
  reply?: string;
  userMessage: string | null;
  createdAt: string;
};

export type WeeklyPlanGeneration = {
  status: 'not_started' | 'generating' | 'ready' | 'failed';
  goalId: string;
  weekStart: string;
  attempts: number;
  error: string | null;
  planId: string | null;
  updatedAt: string | null;
};

export type WeeklyPlanGoalSummary = {
  id: string;
  title: string;
  attributes: Array<{ id: string; name: string }>;
};

export type EnrichedWeeklyPlanAction = WeeklyPlanAction & {
  actionId: string;
  scheduledDate: string;
  goals: WeeklyPlanGoalSummary[];
};

export type V2WeeklyPlanView = Omit<V2WeeklyPlan, 'actions'> & {
  actions: EnrichedWeeklyPlanAction[];
};

export type WeeklyPlanWeekGeneration = {
  status: WeeklyPlanGeneration['status'];
  weekStart: string;
  error: string | null;
  planId: string | null;
  updatedAt: string | null;
  goals: WeeklyPlanGeneration[];
};

export type ConfirmedPlannedAction = WeeklyPlanAction & { weekStarts: string[] };

function ensureSchema(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS v2_weekly_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      week_start TEXT NOT NULL,
      current_revision INTEGER NOT NULL DEFAULT 0,
      active_revision INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, week_start)
    );
    CREATE TABLE IF NOT EXISTS v2_weekly_plan_versions (
      user_id TEXT NOT NULL,
      plan_id TEXT NOT NULL REFERENCES v2_weekly_plans(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'confirmed', 'superseded')),
      actions_json TEXT NOT NULL,
      goal_ids_json TEXT NOT NULL,
      reply TEXT NOT NULL,
      user_message TEXT,
      created_at TEXT NOT NULL,
      confirmed_at TEXT,
      PRIMARY KEY(plan_id, revision)
    );
    CREATE TABLE IF NOT EXISTS v2_weekly_plan_generation (
      user_id TEXT NOT NULL,
      goal_id TEXT NOT NULL REFERENCES v2_goals(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('generating', 'ready', 'failed')),
      attempts INTEGER NOT NULL,
      error TEXT,
      plan_id TEXT REFERENCES v2_weekly_plans(id),
      request_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(user_id, goal_id, week_start)
    );
  `);
  const versionColumns = database.prepare('PRAGMA table_info(v2_weekly_plan_versions)').all() as Array<{ name: string }>;
  if (!versionColumns.some(column => column.name === 'user_message')) database.exec('ALTER TABLE v2_weekly_plan_versions ADD COLUMN user_message TEXT');
}

function withDatabase<T>(operation: (database: DatabaseSync) => T): T {
  const database = openDatabase();
  try {
    ensureSchema(database);
    return operation(database);
  } finally {
    database.close();
  }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(value: string, amount: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function currentWeekStart(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const dateValue = `${parts.find(part => part.type === 'year')!.value}-${parts.find(part => part.type === 'month')!.value}-${parts.find(part => part.type === 'day')!.value}`;
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

function assertWeekStart(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !validDate(value) || new Date(`${value}T00:00:00.000Z`).getUTCDay() !== 1) {
    throw new GoalDraftError('周起始日期必须是有效的星期一。', 400);
  }
}

function readGeneration(database: DatabaseSync, goalId: string, weekStart: string): WeeklyPlanGeneration {
  const row = database.prepare('SELECT * FROM v2_weekly_plan_generation WHERE user_id=? AND goal_id=? AND week_start=?').get(currentUserId(), goalId, weekStart) as Record<string, unknown> | undefined;
  if (!row) return { status: 'not_started', goalId, weekStart, attempts: 0, error: null, planId: null, updatedAt: null };
  return {
    status: row.status as WeeklyPlanGeneration['status'], goalId, weekStart,
    attempts: Number(row.attempts), error: row.error === null ? null : String(row.error),
    planId: row.plan_id === null ? null : String(row.plan_id), updatedAt: String(row.updated_at),
  };
}

export function getWeeklyPlanGeneration(goalId: string, weekStart = currentWeekStart()) {
  assertWeekStart(weekStart);
  return withDatabase(database => readGeneration(database, goalId, weekStart));
}

function loadGoalLookup(database: DatabaseSync): Map<string, WeeklyPlanGoalSummary> {
  const hasGoals = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='v2_goals'").get();
  if (!hasGoals) return new Map();
  const goalRows = database.prepare('SELECT id, title FROM v2_goals WHERE user_id=?').all(currentUserId()) as Array<{ id: string; title: string }>;
  const attrRows = database.prepare('SELECT id, goal_id, name FROM v2_goal_attributes WHERE user_id=? ORDER BY rowid').all(currentUserId()) as Array<{
    id: string;
    goal_id: string;
    name: string;
  }>;
  const attributesByGoal = new Map<string, Array<{ id: string; name: string }>>();
  for (const attr of attrRows) {
    const list = attributesByGoal.get(attr.goal_id) ?? [];
    list.push({ id: attr.id, name: attr.name });
    attributesByGoal.set(attr.goal_id, list);
  }
  return new Map(goalRows.map(goal => [goal.id, {
    id: goal.id,
    title: goal.title,
    attributes: attributesByGoal.get(goal.id) ?? [],
  }]));
}

function enrichPlan(plan: V2WeeklyPlan, goalsById: Map<string, WeeklyPlanGoalSummary>): V2WeeklyPlanView {
  return {
    ...plan,
    actions: plan.actions.map(action => ({
      ...action,
      actionId: action.id,
      scheduledDate: action.date,
      goals: action.goalIds
        .filter(goalId => goalsById.has(goalId))
        .map(goalId => {
          const goal = goalsById.get(goalId)!;
          return {
            id: goal.id,
            title: goal.title,
            attributes: goal.attributes.filter(attribute => action.attributeIds.includes(attribute.id)),
          };
        }),
    })),
  };
}

function readWeekGeneration(database: DatabaseSync, weekStart: string, planId: string | null): WeeklyPlanWeekGeneration {
  const rows = database.prepare(
    'SELECT * FROM v2_weekly_plan_generation WHERE user_id=? AND week_start=? ORDER BY updated_at DESC, goal_id ASC',
  ).all(currentUserId(), weekStart) as Array<Record<string, unknown>>;
  const goals: WeeklyPlanGeneration[] = rows.map(row => ({
    status: row.status as WeeklyPlanGeneration['status'],
    goalId: String(row.goal_id),
    weekStart,
    attempts: Number(row.attempts),
    error: row.error === null ? null : String(row.error),
    planId: row.plan_id === null ? null : String(row.plan_id),
    updatedAt: String(row.updated_at),
  }));
  let status: WeeklyPlanGeneration['status'] = 'not_started';
  let error: string | null = null;
  if (goals.some(item => item.status === 'generating')) {
    status = 'generating';
  } else if (goals.some(item => item.status === 'failed')) {
    status = 'failed';
    error = goals.find(item => item.status === 'failed' && item.error)?.error ?? null;
  } else if (goals.length > 0) {
    status = 'ready';
  }
  return {
    status,
    weekStart,
    error,
    planId: planId ?? goals[0]?.planId ?? null,
    updatedAt: goals[0]?.updatedAt ?? null,
    goals,
  };
}

function mapPlan(database: DatabaseSync, row: Record<string, unknown>, revision: number): V2WeeklyPlan {
  const version = database.prepare('SELECT * FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?').get(String(row.id), revision) as Record<string, unknown> | undefined;
  if (!version) throw new GoalDraftError('找不到每周规划版本', 404);
  return {
    id: String(row.id), weekStart: String(row.week_start), revision,
    activeRevision: row.active_revision === null ? null : Number(row.active_revision),
    status: String(version.status) as V2WeeklyPlan['status'],
    actions: JSON.parse(String(version.actions_json)) as WeeklyPlanAction[],
    reply: String(version.reply),
    userMessage: version.user_message === null ? null : String(version.user_message),
    createdAt: String(version.created_at),
  };
}

export function getWeeklyPlan(id: string) {
  return withDatabase(database => {
    const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown> | undefined;
    if (!row) throw new GoalDraftError('找不到每周规划', 404);
    const revision = Number(row.current_revision);
    const plan = revision > 0 ? mapPlan(database, row, revision) : null;
    const activeRevision = row.active_revision === null ? null : Number(row.active_revision);
    const activePlan = activeRevision === null ? null : mapPlan(database, row, activeRevision);
    const versions = (database.prepare('SELECT revision FROM v2_weekly_plan_versions WHERE plan_id=? ORDER BY revision').all(id) as Array<{ revision: number }>).map(item => mapPlan(database, row, Number(item.revision)));
    return { plan, activePlan, activeRevision, versions };
  });
}

export function getLatestWeeklyPlanForWeek(weekStart: string): V2WeeklyPlan | null {
  assertWeekStart(weekStart);
  return withDatabase(database => {
    const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE user_id=? AND week_start=? AND current_revision > 0').get(currentUserId(), weekStart) as Record<string, unknown> | undefined;
    return row ? mapPlan(database, row, Number(row.current_revision)) : null;
  });
}

function getEnrichedWeeklyPlanFromDatabase(database: DatabaseSync, id: string) {
  const raw = getWeeklyPlanFromDatabase(database, id);
  const goalsById = loadGoalLookup(database);
  const plan = raw.plan ? enrichPlan(raw.plan, goalsById) : null;
  const activePlan = raw.activePlan ? enrichPlan(raw.activePlan, goalsById) : null;
  const draft = plan && plan.status === 'draft' ? plan : null;
  const versions = raw.versions.map(version => enrichPlan(version, goalsById));
  return { plan, draft, activePlan, activeRevision: raw.activeRevision, versions };
}

export function getWeeklyPlanByWeekStart(weekStart: string) {
  assertWeekStart(weekStart);
  return withDatabase(database => {
    const row = database.prepare('SELECT id FROM v2_weekly_plans WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as { id: string } | undefined;
    const generation = readWeekGeneration(database, weekStart, row?.id ?? null);
    if (!row) {
      return {
        weekStart,
        plan: null,
        draft: null,
        activePlan: null,
        activeRevision: null,
        versions: [],
        generation,
      };
    }
    return {
      weekStart,
      ...getEnrichedWeeklyPlanFromDatabase(database, row.id),
      generation,
    };
  });
}

export function getWeeklyPlanForGoal(goalId: string, weekStart = currentWeekStart()) {
  assertWeekStart(weekStart);
  getEnabledGoal(goalId);
  return withDatabase(database => {
    const generation = readGeneration(database, goalId, weekStart);
    const row = database.prepare('SELECT id FROM v2_weekly_plans WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as { id: string } | undefined;
    return {
      generation,
      ...(row
        ? getEnrichedWeeklyPlanFromDatabase(database, row.id)
        : { plan: null, draft: null, activePlan: null, activeRevision: null, versions: [] }),
    };
  });
}

/** Returns scheduled actions from each week’s currently confirmed revision. */
export function listConfirmedWeeklyPlanActions(startDate: string, endDate: string): WeeklyPlanAction[] {
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw new GoalDraftError('查询日期范围无效。', 400);
  }
  return withDatabase(database => {
    const rows = database.prepare(`
      SELECT versions.actions_json
      FROM v2_weekly_plans AS plans
      JOIN v2_weekly_plan_versions AS versions
        ON versions.plan_id = plans.id AND versions.revision = plans.active_revision
      WHERE plans.user_id=? AND plans.active_revision IS NOT NULL AND versions.status = 'confirmed'
    `).all(currentUserId()) as Array<{ actions_json: string }>;
    return rows.flatMap(row => (JSON.parse(row.actions_json) as WeeklyPlanAction[])
      .filter(action => action.date >= startDate && action.date <= endDate));
  });
}

export function getConfirmedWeeklyPlanForWeek(weekStart: string): V2WeeklyPlan | null {
  assertWeekStart(weekStart);
  return withDatabase(database => {
    const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE user_id=? AND week_start=? AND active_revision IS NOT NULL').get(currentUserId(), weekStart) as Record<string, unknown> | undefined;
    return row ? mapPlan(database, row, Number(row.active_revision)) : null;
  });
}

function getWeeklyPlanFromDatabase(database: DatabaseSync, id: string) {
  const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown>;
  const revision = Number(row.current_revision);
  const plan = revision > 0 ? mapPlan(database, row, revision) : null;
  const activeRevision = row.active_revision === null ? null : Number(row.active_revision);
  const activePlan = activeRevision === null ? null : mapPlan(database, row, activeRevision);
  const versions = (database.prepare('SELECT revision FROM v2_weekly_plan_versions WHERE plan_id=? ORDER BY revision').all(id) as Array<{ revision: number }>).map(item => mapPlan(database, row, Number(item.revision)));
  return { plan, activePlan, activeRevision, versions };
}

export function findConfirmedPlannedActionInDatabase(database: DatabaseSync, actionId: string): ConfirmedPlannedAction | null {
  const rows = database.prepare(`SELECT p.week_start, p.id, p.active_revision, v.actions_json
    FROM v2_weekly_plans p
    JOIN v2_weekly_plan_versions v ON v.plan_id=p.id AND v.revision=p.active_revision
    WHERE p.user_id=? AND p.active_revision IS NOT NULL
    ORDER BY p.week_start DESC`).all(currentUserId()) as Array<{ week_start: string; actions_json: string }>;
  const occurrences = rows.flatMap(row => {
    const actions = JSON.parse(row.actions_json) as WeeklyPlanAction[];
    const action = actions.find(item => item.id === actionId);
    return action ? [{ action, weekStart: row.week_start }] : [];
  });
  if (!occurrences.length) return null;
  const latest = occurrences[0].action;
  return { ...latest, weekStarts: occurrences.map(item => item.weekStart) };
}

/** Reads an action only when it appears in a currently confirmed weekly plan. */
export function getConfirmedPlannedAction(actionId: string): ConfirmedPlannedAction | null {
  return withDatabase(database => findConfirmedPlannedActionInDatabase(database, actionId));
}

function validateActions(input: {
  actions: Array<{ operation: 'add' | 'update'; id?: string; title: string; description: string; date: string; goalIds: string[]; attributeIds: string[] }>;
  goals: GoalV2[];
  weekStart: string;
  previous: WeeklyPlanAction[];
}): WeeklyPlanAction[] {
  const goalsById = new Map(input.goals.map(goal => [goal.id, goal]));
  const attributesById = new Map(input.goals.flatMap(goal => goal.attributes.map(attribute => [attribute.id, goal.id] as const)));
  const previousById = new Map(input.previous.map(action => [action.id, action]));
  const assignedIds = new Set<string>();
  const updated = input.actions.map((action, index) => {
    if (!action.title.trim() || !validDate(action.date) || action.date < input.weekStart || action.date > addDays(input.weekStart, 6)) {
      throw new GoalDraftError(`第 ${index + 1} 个行动的名称或安排日期无效。`, 502);
    }
    if (!action.goalIds.length || new Set(action.goalIds).size !== action.goalIds.length
      || action.goalIds.some(id => !goalsById.has(id))) {
      throw new GoalDraftError(`第 ${index + 1} 个行动关联了不存在的目标。`, 502);
    }
    if (!action.attributeIds.length || new Set(action.attributeIds).size !== action.attributeIds.length
      || action.attributeIds.some(id => !attributesById.has(id) || !action.goalIds.includes(attributesById.get(id)!))) {
      throw new GoalDraftError(`第 ${index + 1} 个行动关联了不属于相关目标的属性。`, 502);
    }
    let id: string;
    if (action.operation === 'update') {
      if (!action.id || !previousById.has(action.id)) throw new GoalDraftError(`第 ${index + 1} 个修改行动必须引用当前版本中的有效 ID。`, 502);
      id = action.id;
    } else {
      if (action.id) throw new GoalDraftError(`第 ${index + 1} 个新增行动不能指定旧 ID。`, 502);
      id = randomUUID();
    }
    if (assignedIds.has(id)) throw new GoalDraftError('行动 ID 必须唯一。', 502);
    assignedIds.add(id);
    return { id, title: action.title.trim(), description: action.description.trim(), date: action.date, goalIds: [...action.goalIds], attributeIds: [...action.attributeIds] };
  });
  const preserved = input.previous.filter(action => !assignedIds.has(action.id));
  return [...updated, ...preserved];
}

export function validateWeeklyPlanProposal(input: {
  weekStart: string;
  goals: GoalV2[];
  actions: WeeklyPlanAgentResult['actions'];
  previous: WeeklyPlanAction[];
}) {
  return validateActions(input);
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message : '规划生成失败，请检查 Agent 服务后重试。';
}

function goalSnapshot(goals: GoalV2[]) {
  return goals.map(goal => `${goal.id}:${goal.attributes.map(attribute => attribute.id).sort().join(',')}`).sort();
}

function actionCoversGoal(action: WeeklyPlanAction, goal: GoalV2) {
  return action.goalIds.includes(goal.id)
    && action.attributeIds.some(attributeId => goal.attributes.some(attribute => attribute.id === attributeId));
}

/** Persist a server-validated weekly-plan proposal produced by a related workflow. */
export function saveWeeklyPlanDraft(input: {
  weekStart: string;
  expectedRevision: number;
  actions: WeeklyPlanAction[];
  goals: GoalV2[];
  reply: string;
  userMessage: string | null;
}) {
  assertWeekStart(input.weekStart);
  if (!input.goals.length) throw new GoalDraftError('没有已启用目标，无法保存每周规划。', 409);
  const currentSnapshot = goalSnapshot(input.goals);
  if (JSON.stringify(goalSnapshot(listEnabledGoals())) !== JSON.stringify(currentSnapshot)) {
    throw new GoalDraftError('已启用目标发生变化，请刷新后重试。', 409);
  }
  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      if (JSON.stringify(persistedGoalSnapshot(database)) !== JSON.stringify(currentSnapshot)) {
        throw new GoalDraftError('已启用目标发生变化，请刷新后重试。', 409);
      }
      const now = new Date().toISOString();
      let row = database.prepare('SELECT * FROM v2_weekly_plans WHERE week_start=?').get(input.weekStart) as Record<string, unknown> | undefined;
      if (!row) {
        const id = randomUUID();
        database.prepare('INSERT INTO v2_weekly_plans (id,user_id,week_start,current_revision,active_revision,created_at,updated_at) VALUES (?,?,?,0,NULL,?,?)')
          .run(id, currentUserId(), input.weekStart, now, now);
        row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown>;
      }
      if (Number(row.current_revision) !== input.expectedRevision) {
        throw new GoalDraftError('下周规划已有新版本，请刷新后重新生成周复盘。', 409);
      }
      const revision = Number(row.current_revision) + 1;
      if (revision > 1) database.prepare("UPDATE v2_weekly_plan_versions SET status='superseded' WHERE plan_id=? AND revision=? AND status='draft'")
        .run(String(row.id), revision - 1);
      database.prepare(`INSERT INTO v2_weekly_plan_versions (user_id,plan_id,revision,status,actions_json,goal_ids_json,reply,user_message,created_at,confirmed_at)
        VALUES (?,?,?,'draft',?,?,?,?,?,NULL)`).run(currentUserId(), String(row.id), revision, JSON.stringify(input.actions),
        JSON.stringify(input.goals.map(goal => goal.id)), input.reply, input.userMessage, now);
      database.prepare('UPDATE v2_weekly_plans SET current_revision=?,updated_at=? WHERE id=?').run(revision, now, String(row.id));
      const saved = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=?').get(String(row.id)) as Record<string, unknown>;
      const plan = mapPlan(database, saved, revision);
      database.exec('COMMIT');
      return plan;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

function persistedGoalSnapshot(database: DatabaseSync) {
  const goals = database.prepare('SELECT id FROM v2_goals WHERE user_id=? ORDER BY id').all(currentUserId()) as Array<{ id: string }>;
  return goals.map(goal => {
    const attributes = database.prepare('SELECT id FROM v2_goal_attributes WHERE goal_id=? ORDER BY id').all(goal.id) as Array<{ id: string }>;
    return `${goal.id}:${attributes.map(attribute => attribute.id).join(',')}`;
  }).sort();
}

export async function generateWeeklyPlanForGoal(goalId: string, weekStart = currentWeekStart()) {
  assertWeekStart(weekStart);
  getEnabledGoal(goalId);
  const goals = listEnabledGoals();
  const requestId = randomUUID();
  const start = withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const now = new Date().toISOString();
      let row = database.prepare('SELECT * FROM v2_weekly_plans WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as Record<string, unknown> | undefined;
      if (!row) {
        database.prepare('INSERT INTO v2_weekly_plans (id,user_id,week_start,current_revision,active_revision,created_at,updated_at) VALUES (?,?,?,0,NULL,?,?)')
          .run(randomUUID(), currentUserId(), weekStart, now, now);
        row = database.prepare('SELECT * FROM v2_weekly_plans WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as Record<string, unknown>;
      }
      const prior = database.prepare('SELECT attempts FROM v2_weekly_plan_generation WHERE user_id=? AND goal_id=? AND week_start=?').get(currentUserId(), goalId, weekStart) as { attempts: number } | undefined;
      database.prepare(`INSERT INTO v2_weekly_plan_generation (user_id,goal_id,week_start,status,attempts,error,plan_id,request_id,updated_at)
        VALUES (?,?,?,'generating',?,NULL,?,?,?)
        ON CONFLICT(user_id,goal_id,week_start) DO UPDATE SET status='generating',attempts=excluded.attempts,error=NULL,plan_id=excluded.plan_id,request_id=excluded.request_id,updated_at=excluded.updated_at`)
        .run(currentUserId(), goalId, weekStart, (prior?.attempts ?? 0) + 1, String(row.id), requestId, now);
      const revision = Number(row.current_revision);
      const current = revision > 0
        ? JSON.parse(String((database.prepare('SELECT actions_json FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?').get(String(row.id), revision) as { actions_json: string }).actions_json)) as WeeklyPlanAction[]
        : [];
      database.exec('COMMIT');
      return { planId: String(row.id), baselineRevision: revision, baselineActiveRevision: row.active_revision === null ? null : Number(row.active_revision), current };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });

  try {
    const requiredGoals = goals.filter(goal => !start.current.some(action => actionCoversGoal(action, goal)));
    const proposal = await proposeWeeklyPlan({
      weekStart, goals, currentPlan: start.baselineRevision ? { actions: start.current } : null,
      focusGoalId: goalId, requiredGoalIds: requiredGoals.map(goal => goal.id), requiredGoals,
    });
    const actions = validateActions({ actions: proposal.actions, goals, weekStart, previous: start.current });
    const uncoveredGoals = goals.filter(goal => !actions.some(action => actionCoversGoal(action, goal)));
    if (uncoveredGoals.length) {
      const focusMissing = uncoveredGoals.some(goal => goal.id === goalId);
      throw new GoalDraftError(focusMissing
        ? 'Agent 没有为新启用目标及其属性生成关联行动。'
        : 'Agent 没有为每个已启用目标及其属性生成关联行动。', 502);
    }
    if (JSON.stringify(goalSnapshot(listEnabledGoals())) !== JSON.stringify(goalSnapshot(goals))) {
      throw new GoalDraftError('已启用目标发生变化，请基于最新目标重新生成规划。', 409);
    }
    return withDatabase(database => {
      database.exec('BEGIN IMMEDIATE');
      try {
        const generation = database.prepare('SELECT request_id FROM v2_weekly_plan_generation WHERE user_id=? AND goal_id=? AND week_start=?').get(currentUserId(), goalId, weekStart) as { request_id: string };
        if (generation.request_id !== requestId) throw new GoalDraftError('已有更新的规划生成请求，请读取最新状态。', 409);
        const planRow = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=?').get(start.planId) as Record<string, unknown>;
        if (Number(planRow.current_revision) !== start.baselineRevision
          || (planRow.active_revision === null ? null : Number(planRow.active_revision)) !== start.baselineActiveRevision) {
          throw new GoalDraftError('规划已有新版本或已确认，请刷新后重试。', 409);
        }
        if (JSON.stringify(persistedGoalSnapshot(database)) !== JSON.stringify(goalSnapshot(goals))) {
          throw new GoalDraftError('已启用目标发生变化，请基于最新目标重新生成规划。', 409);
        }
        const nextRevision = start.baselineRevision + 1;
        const now = new Date().toISOString();
        if (start.baselineRevision > 0) database.prepare("UPDATE v2_weekly_plan_versions SET status='superseded' WHERE plan_id=? AND revision=? AND status='draft'")
          .run(start.planId, start.baselineRevision);
        database.prepare(`INSERT INTO v2_weekly_plan_versions (user_id,plan_id,revision,status,actions_json,goal_ids_json,reply,user_message,created_at,confirmed_at)
          VALUES (?,?,?,'draft',?,?,?,?,?,NULL)`)
          .run(currentUserId(), start.planId, nextRevision, JSON.stringify(actions), JSON.stringify(goals.map(goal => goal.id)), proposal.reply, null, now);
        database.prepare('UPDATE v2_weekly_plans SET current_revision=?,updated_at=? WHERE id=?').run(nextRevision, now, start.planId);
        database.prepare("UPDATE v2_weekly_plan_generation SET status='ready',error=NULL,plan_id=?,updated_at=? WHERE user_id=? AND goal_id=? AND week_start=? AND request_id=?")
          .run(start.planId, now, currentUserId(), goalId, weekStart, requestId);
        const latest = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=?').get(start.planId) as Record<string, unknown>;
        const plan = enrichPlan(mapPlan(database, latest, nextRevision), loadGoalLookup(database));
        database.exec('COMMIT');
        return { generation: readGeneration(database, goalId, weekStart), plan };
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    });
  } catch (error) {
    withDatabase(database => {
      database.prepare("UPDATE v2_weekly_plan_generation SET status='failed',error=?,updated_at=? WHERE user_id=? AND goal_id=? AND week_start=? AND request_id=?")
        .run(safeError(error), new Date().toISOString(), currentUserId(), goalId, weekStart, requestId);
    });
    throw error;
  }
}

function findPlanIdByWeekStart(weekStart: string): string {
  assertWeekStart(weekStart);
  return withDatabase(database => {
    const row = database.prepare('SELECT id, current_revision FROM v2_weekly_plans WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as {
      id: string;
      current_revision: number;
    } | undefined;
    if (!row || Number(row.current_revision) === 0) throw new GoalDraftError('找不到每周规划', 404);
    return row.id;
  });
}

export async function editWeeklyPlan(id: string, revisionValue: unknown, messageValue: unknown) {
  if (!Number.isInteger(revisionValue) || Number(revisionValue) < 1) throw new GoalDraftError('请提供当前规划版本。', 400);
  const revision = Number(revisionValue);
  if (typeof messageValue !== 'string' || !messageValue.trim()) throw new GoalDraftError('请输入规划调整意见。', 400);
  const message = messageValue.trim();
  const initial = withDatabase(database => {
    const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown> | undefined;
    if (!row || Number(row.current_revision) === 0) throw new GoalDraftError('找不到每周规划', 404);
    if (Number(row.current_revision) !== revision) throw new GoalDraftError('规划已有新版本，请刷新后继续。', 409);
    const current = JSON.parse(String((database.prepare('SELECT actions_json FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?').get(id, revision) as { actions_json: string }).actions_json)) as WeeklyPlanAction[];
    const goalIds = JSON.parse(String((database.prepare('SELECT goal_ids_json FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?').get(id, revision) as { goal_ids_json: string }).goal_ids_json)) as string[];
    return { row, current, goals: listEnabledGoals().filter(goal => goalIds.includes(goal.id)) };
  });
  const dragMove = message.match(/^请将行动 ID (.+?) 的日期调整为 (\d{4}-\d{2}-\d{2})，其他行动保持不变。$/);
  const movingAction = dragMove ? initial.current.find(action => action.id === dragMove[1]) : undefined;
  if (dragMove && !movingAction) throw new GoalDraftError('找不到要移动的行动。', 404);
  const proposal = dragMove && movingAction
    ? { reply: `已将「${movingAction.title}」移到 ${dragMove[2]}。`, actions: [{ ...movingAction, operation: 'update' as const, date: dragMove[2] }] }
    : await proposeWeeklyPlan({ weekStart: String(initial.row.week_start), goals: initial.goals, currentPlan: { actions: initial.current }, message });
  const actions = validateActions({ actions: proposal.actions, goals: initial.goals, weekStart: String(initial.row.week_start), previous: initial.current });
  if (JSON.stringify(goalSnapshot(listEnabledGoals())) !== JSON.stringify(goalSnapshot(initial.goals))) {
    throw new GoalDraftError('相关目标发生变化，请刷新后重新调整规划。', 409);
  }
  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown>;
      if (Number(row.current_revision) !== revision) throw new GoalDraftError('规划已有新版本，请刷新后继续。', 409);
      if (JSON.stringify(persistedGoalSnapshot(database)) !== JSON.stringify(goalSnapshot(initial.goals))) {
        throw new GoalDraftError('相关目标发生变化，请刷新后重新调整规划。', 409);
      }
      const nextRevision = revision + 1;
      const now = new Date().toISOString();
      database.prepare("UPDATE v2_weekly_plan_versions SET status='superseded' WHERE plan_id=? AND revision=? AND status='draft'")
        .run(id, revision);
      database.prepare(`INSERT INTO v2_weekly_plan_versions (user_id,plan_id,revision,status,actions_json,goal_ids_json,reply,user_message,created_at,confirmed_at)
        VALUES (?,?,?,'draft',?,?,?,?,?,NULL)`)
        .run(currentUserId(), id, nextRevision, JSON.stringify(actions), JSON.stringify(initial.goals.map(goal => goal.id)), proposal.reply, message, now);
      database.prepare('UPDATE v2_weekly_plans SET current_revision=?,updated_at=? WHERE id=?').run(nextRevision, now, id);
      const updated = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown>;
      const plan = mapPlan(database, updated, nextRevision);
      database.exec('COMMIT');
      return { plan, reply: proposal.reply };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

export async function editWeeklyPlanByWeekStart(weekStart: string, revisionValue: unknown, messageValue: unknown) {
  assertWeekStart(weekStart);
  if (!Number.isInteger(revisionValue) || Number(revisionValue) < 1) throw new GoalDraftError('请提供当前规划版本。', 400);
  if (typeof messageValue !== 'string' || !messageValue.trim()) throw new GoalDraftError('请输入规划调整意见。', 400);
  const id = findPlanIdByWeekStart(weekStart);
  const result = await editWeeklyPlan(id, revisionValue, messageValue);
  return withDatabase(database => {
    const goalsById = loadGoalLookup(database);
    const enrichedPlan = enrichPlan(result.plan, goalsById);
    const generation = readWeekGeneration(database, weekStart, id);
    return {
      weekStart,
      plan: enrichedPlan,
      draft: enrichedPlan,
      reply: result.reply,
      generation,
    };
  });
}

export function confirmWeeklyPlan(id: string, revisionValue: unknown) {
  if (!Number.isInteger(revisionValue) || Number(revisionValue) < 1) throw new GoalDraftError('请提供要确认的规划版本。', 400);
  const revision = Number(revisionValue);
  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown> | undefined;
      if (!row || Number(row.current_revision) === 0) throw new GoalDraftError('找不到每周规划', 404);
      if (Number(row.current_revision) !== revision) throw new GoalDraftError('规划已有新版本，请刷新后再确认。', 409);
      const version = database.prepare('SELECT status,goal_ids_json FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?').get(id, revision) as { status: string; goal_ids_json: string } | undefined;
      if (!version) throw new GoalDraftError('找不到待确认的规划版本', 404);
      if (version.status === 'confirmed' && Number(row.active_revision) === revision) {
        database.exec('COMMIT');
        return { ...getWeeklyPlanFromDatabase(database, id), plan: mapPlan(database, row, revision) };
      }
      if (version.status !== 'draft') throw new GoalDraftError('只能确认当前待确认的规划版本。', 409);
      const currentGoalIds = (database.prepare('SELECT id FROM v2_goals WHERE user_id=? ORDER BY id').all(currentUserId()) as Array<{ id: string }>).map(goal => goal.id);
      const plannedGoalIds = JSON.parse(version.goal_ids_json) as string[];
      if (currentGoalIds.length !== plannedGoalIds.length || currentGoalIds.some(goalId => !plannedGoalIds.includes(goalId))) {
        throw new GoalDraftError('已启用目标发生变化，请先生成包含最新目标的规划。', 409);
      }
      if (row.active_revision !== null) database.prepare("UPDATE v2_weekly_plan_versions SET status='superseded' WHERE plan_id=? AND revision=? AND status='confirmed'")
        .run(id, Number(row.active_revision));
      const now = new Date().toISOString();
      database.prepare("UPDATE v2_weekly_plan_versions SET status='confirmed',confirmed_at=? WHERE plan_id=? AND revision=?")
        .run(now, id, revision);
      database.prepare('UPDATE v2_weekly_plans SET active_revision=?,updated_at=? WHERE id=?').run(revision, now, id);
      const confirmed = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown>;
      const plan = mapPlan(database, confirmed, revision);
      database.exec('COMMIT');
      return { ...getWeeklyPlanFromDatabase(database, id), plan };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

export function confirmWeeklyPlanByWeekStart(weekStart: string, revisionValue: unknown) {
  assertWeekStart(weekStart);
  if (!Number.isInteger(revisionValue) || Number(revisionValue) < 1) throw new GoalDraftError('请提供要确认的规划版本。', 400);
  const id = findPlanIdByWeekStart(weekStart);
  const result = confirmWeeklyPlan(id, revisionValue);
  return withDatabase(database => {
    const goalsById = loadGoalLookup(database);
    const plan = enrichPlan(result.plan, goalsById);
    const activePlan = result.activePlan ? enrichPlan(result.activePlan, goalsById) : null;
    const versions = result.versions.map(version => enrichPlan(version, goalsById));
    const generation = readWeekGeneration(database, weekStart, id);
    return {
      weekStart,
      plan,
      draft: null,
      activePlan,
      activeRevision: result.activeRevision,
      versions,
      generation,
    };
  });
}

export function restoreWeeklyPlanDraftByWeekStart(weekStart: string, revisionValue: unknown) {
  assertWeekStart(weekStart);
  if (!Number.isInteger(revisionValue) || Number(revisionValue) < 1) throw new GoalDraftError('请提供要恢复的规划版本。', 400);
  const targetRevision = Number(revisionValue);
  const id = findPlanIdByWeekStart(weekStart);
  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const row = database.prepare('SELECT * FROM v2_weekly_plans WHERE id=? AND user_id=?').get(id, currentUserId()) as Record<string, unknown> | undefined;
      if (!row || Number(row.current_revision) === 0) throw new GoalDraftError('找不到每周规划', 404);
      const currentRevision = Number(row.current_revision);
      const targetVersion = database.prepare('SELECT actions_json,goal_ids_json,reply FROM v2_weekly_plan_versions WHERE plan_id=? AND revision=?')
        .get(id, targetRevision) as { actions_json: string; goal_ids_json: string; reply: string | null } | undefined;
      if (!targetVersion) throw new GoalDraftError('找不到要恢复的规划版本', 404);

      if (targetRevision !== currentRevision) {
        const nextRevision = currentRevision + 1;
        const now = new Date().toISOString();
        const reply = targetVersion.reply || `已恢复至 v${targetRevision} 的规划内容。`;
        database.prepare("UPDATE v2_weekly_plan_versions SET status='superseded' WHERE plan_id=? AND revision=? AND status='draft'")
          .run(id, currentRevision);
        database.prepare(`INSERT INTO v2_weekly_plan_versions (user_id,plan_id,revision,status,actions_json,goal_ids_json,reply,user_message,created_at,confirmed_at)
          VALUES (?,?,?,'draft',?,?,?,?,?,NULL)`)
          .run(currentUserId(), id, nextRevision, targetVersion.actions_json, targetVersion.goal_ids_json, reply, `恢复至 v${targetRevision}`, now);
        database.prepare('UPDATE v2_weekly_plans SET current_revision=?,updated_at=? WHERE id=?').run(nextRevision, now, id);
      }

      const enriched = getEnrichedWeeklyPlanFromDatabase(database, id);
      const generation = readWeekGeneration(database, weekStart, id);
      database.exec('COMMIT');
      return { weekStart, ...enriched, generation };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

