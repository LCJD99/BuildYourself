import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { GoalDraftError, getEnabledGoal, listEnabledGoals, type GoalV2 } from './goal-drafts-v2';
import { openDatabase } from './store';
import { currentUserId } from './user-context';
import { proposeActionAssessment, type ActionAssessmentResult } from './action-feedback-agent';
import { findConfirmedPlannedActionInDatabase, getConfirmedPlannedAction, type ConfirmedPlannedAction } from './weekly-plans-v2';

export type ActionFeedbackKind = 'planned_action' | 'unplanned_action' | 'misc';
export type ActionFeedbackSource = 'planned' | 'unplanned' | 'misc';

export type ActionGoalSummary = {
  id: string;
  title: string;
  attributes: Array<{ id: string; name: string }>;
};

export type LinkedActionSummary = {
  id: string;
  actionId: string;
  title: string;
  description: string;
  source: 'planned' | 'unplanned';
  scheduledDate: string | null;
  performedOn: string | null;
  goals: ActionGoalSummary[];
  goalIds: string[];
  attributeIds: string[];
};

export type LinkedMiscSummary = {
  id: string;
  title: string;
  message: string;
  performedOn: string;
  submittedAt: string;
};

export type ActionFeedback = {
  id: string;
  kind: ActionFeedbackKind;
  source: ActionFeedbackSource;
  actionId: string | null;
  message: string;
  performedOn: string | null;
  submittedAt: string;
  assessment: Pick<ActionAssessmentResult, 'completion' | 'confidence' | 'reply'>;
  contributions: Array<{
    id: string;
    goalId: string;
    attributeId: string;
    amount: number;
    cumulativeAmount: number;
  }>;
  action: LinkedActionSummary | null;
  misc: LinkedMiscSummary | null;
};

export type UnplannedCalendarAction = {
  action: ConfirmedPlannedAction;
  performedOn: string;
  submittedAt: string;
  completionFraction: number;
};

type StoredActionContext = {
  action: ConfirmedPlannedAction;
  goals: GoalV2[];
};

function ensureSchema(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS v2_action_feedback (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      request_fingerprint TEXT NOT NULL,
      action_id TEXT,
      action_snapshot_json TEXT NOT NULL,
      message TEXT NOT NULL,
      performed_on TEXT,
      completion REAL NOT NULL CHECK (completion >= 0 AND completion <= 1),
      confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
      reply TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS v2_action_feedback_action_created
      ON v2_action_feedback(user_id, action_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS v2_attribute_contributions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      feedback_id TEXT NOT NULL REFERENCES v2_action_feedback(id) ON DELETE CASCADE,
      action_id TEXT NOT NULL,
      goal_id TEXT NOT NULL,
      attribute_id TEXT NOT NULL REFERENCES v2_goal_attributes(id),
      amount REAL NOT NULL CHECK (amount > 0),
      cumulative_amount REAL NOT NULL CHECK (cumulative_amount > 0),
      created_at TEXT NOT NULL,
      UNIQUE(feedback_id, attribute_id)
    );
    CREATE INDEX IF NOT EXISTS v2_attribute_contributions_action_attribute
      ON v2_attribute_contributions(action_id, attribute_id);
    CREATE INDEX IF NOT EXISTS v2_attribute_contributions_goal_attribute
      ON v2_attribute_contributions(goal_id, attribute_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS v2_unplanned_action_kinds (
      user_id TEXT NOT NULL,
      feedback_id TEXT PRIMARY KEY REFERENCES v2_action_feedback(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('action','misc'))
    );
  `);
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

function currentShanghaiDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return `${parts.find(part => part.type === 'year')!.value}-${parts.find(part => part.type === 'month')!.value}-${parts.find(part => part.type === 'day')!.value}`;
}

function loadGoalLookupFromDatabase(database: DatabaseSync): Map<string, ActionGoalSummary> {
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

function buildGoalsForAction(
  goalIds: string[],
  attributeIds: string[],
  goalsById: Map<string, ActionGoalSummary>,
): ActionGoalSummary[] {
  return goalIds
    .filter(goalId => goalsById.has(goalId))
    .map(goalId => {
      const goal = goalsById.get(goalId)!;
      return {
        id: goal.id,
        title: goal.title,
        attributes: goal.attributes.filter(attribute => attributeIds.includes(attribute.id)),
      };
    });
}

function mapFeedback(
  database: DatabaseSync,
  row: Record<string, unknown>,
  goalsById = loadGoalLookupFromDatabase(database),
): ActionFeedback {
  const id = String(row.id);
  const unplannedKind = row.unplanned_kind === undefined
    ? (database.prepare('SELECT kind FROM v2_unplanned_action_kinds WHERE user_id=? AND feedback_id=?').get(currentUserId(), id) as { kind: string } | undefined)?.kind ?? null
    : (row.unplanned_kind === null ? null : String(row.unplanned_kind));
  const kind: ActionFeedbackKind = unplannedKind === 'misc'
    ? 'misc'
    : unplannedKind === 'action'
      ? 'unplanned_action'
      : 'planned_action';
  const source: ActionFeedbackSource = kind === 'misc'
    ? 'misc'
    : kind === 'unplanned_action'
      ? 'unplanned'
      : 'planned';
  const performedOn = row.performed_on === null || row.performed_on === undefined ? null : String(row.performed_on);
  const submittedAt = String(row.created_at);
  const message = String(row.message);
  const contributions = database.prepare(`SELECT id,goal_id,attribute_id,amount,cumulative_amount
    FROM v2_attribute_contributions WHERE user_id=? AND feedback_id=? ORDER BY rowid`).all(currentUserId(), id) as Array<Record<string, unknown>>;

  let actionId: string | null = null;
  let action: LinkedActionSummary | null = null;
  let misc: LinkedMiscSummary | null = null;

  if (kind === 'misc') {
    misc = {
      id,
      title: message.trim().slice(0, 100),
      message,
      performedOn: performedOn ?? submittedAt.slice(0, 10),
      submittedAt,
    };
  } else {
    const actionSource: 'planned' | 'unplanned' = kind === 'unplanned_action' ? 'unplanned' : 'planned';
    actionId = String(row.action_id);
    const snapshot = JSON.parse(String(row.action_snapshot_json)) as ConfirmedPlannedAction;
    const resolved = actionSource === 'planned'
      ? (findConfirmedPlannedActionInDatabase(database, actionId) ?? snapshot)
      : snapshot;
    action = {
      id: resolved.id,
      actionId: resolved.id,
      title: resolved.title,
      description: resolved.description,
      source: actionSource,
      scheduledDate: actionSource === 'planned' ? resolved.date : null,
      performedOn,
      goals: buildGoalsForAction(resolved.goalIds, resolved.attributeIds, goalsById),
      goalIds: resolved.goalIds,
      attributeIds: resolved.attributeIds,
    };
  }

  return {
    id,
    kind,
    source,
    actionId,
    message,
    performedOn,
    submittedAt,
    assessment: {
      completion: Number(row.completion),
      confidence: Number(row.confidence),
      reply: String(row.reply),
    },
    contributions: contributions.map(contribution => ({
      id: String(contribution.id),
      goalId: String(contribution.goal_id),
      attributeId: String(contribution.attribute_id),
      amount: Number(contribution.amount),
      cumulativeAmount: Number(contribution.cumulative_amount),
    })),
    action,
    misc,
  };
}

function feedbackResponsePayload(feedback: ActionFeedback) {
  return {
    id: feedback.id,
    kind: feedback.kind,
    source: feedback.source,
    actionId: feedback.actionId,
    message: feedback.message,
    performedOn: feedback.performedOn,
    submittedAt: feedback.submittedAt,
    assessment: feedback.assessment,
    contributions: feedback.contributions,
    action: feedback.action,
    misc: feedback.misc,
    feedback,
  };
}

function readFeedbackRowByKey(database: DatabaseSync, idempotencyKey: string) {
  return database.prepare(`SELECT f.*, k.kind AS unplanned_kind
    FROM v2_action_feedback f
    LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
    WHERE f.user_id=? AND f.idempotency_key=?`).get(currentUserId(), idempotencyKey) as Record<string, unknown> | undefined;
}

export function getActionFeedback(id: string) {
  return withDatabase(database => {
    const row = database.prepare(`SELECT f.*, k.kind AS unplanned_kind
      FROM v2_action_feedback f
      LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
      WHERE f.user_id=? AND f.id=?`).get(currentUserId(), id) as Record<string, unknown> | undefined;
    if (!row) throw new GoalDraftError('找不到行动反馈', 404);
    return feedbackResponsePayload(mapFeedback(database, row));
  });
}

export function getActionFeedbackForAction(actionId: string): ActionFeedback[] {
  return withDatabase(database => {
    const goalsById = loadGoalLookupFromDatabase(database);
    const rows = database.prepare(`SELECT f.*, k.kind AS unplanned_kind
      FROM v2_action_feedback f
      LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
      WHERE f.user_id=? AND f.action_id=? AND (k.kind IS NULL OR k.kind='action')
      ORDER BY f.created_at ASC, f.rowid ASC`).all(currentUserId(), actionId) as Array<Record<string, unknown>>;
    return rows.map(row => mapFeedback(database, row, goalsById));
  });
}

export function getGoalAttributeContributions(goalId: string, attributeId: string) {
  const goal = getEnabledGoal(goalId);
  if (!goal.attributes.some(attribute => attribute.id === attributeId)) throw new GoalDraftError('找不到该目标属性', 404);
  return withDatabase(database => {
    const rows = database.prepare(`SELECT c.id AS contribution_id,c.action_id,c.goal_id,c.attribute_id,c.amount,c.cumulative_amount,
        f.id AS feedback_id,f.message,f.performed_on,f.completion,f.confidence,f.reply,f.created_at
      FROM v2_attribute_contributions c JOIN v2_action_feedback f ON f.id=c.feedback_id
      WHERE c.user_id=? AND c.goal_id=? AND c.attribute_id=? ORDER BY c.created_at,c.id`).all(currentUserId(), goalId, attributeId) as Array<Record<string, unknown>>;
    return rows.map(row => ({
      id: String(row.contribution_id),
      actionId: String(row.action_id),
      goalId: String(row.goal_id),
      attributeId: String(row.attribute_id),
      amount: Number(row.amount),
      cumulativeAmount: Number(row.cumulative_amount),
      feedbackId: String(row.feedback_id),
      message: String(row.message),
      performedOn: row.performed_on === null ? null : String(row.performed_on),
      submittedAt: String(row.created_at),
      assessment: { completion: Number(row.completion), confidence: Number(row.confidence), reply: String(row.reply) },
    }));
  });
}

export function getLatestActionFeedbackMetaByIds(actionIds: string[]): Record<string, {
  completionFraction: number | null;
  performedOn: string | null;
  submittedAt: string | null;
}> {
  const uniqueIds = [...new Set(actionIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))];
  if (!uniqueIds.length) return {};
  return withDatabase(database => {
    const placeholders = uniqueIds.map(() => '?').join(',');
    const rows = database.prepare(`SELECT f.action_id,f.completion,f.performed_on,f.created_at
      FROM v2_action_feedback f
      LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
      WHERE f.user_id=? AND f.action_id IN (${placeholders}) AND (k.kind IS NULL OR k.kind='action')
      ORDER BY f.created_at DESC, f.rowid DESC`).all(currentUserId(), ...uniqueIds) as Array<{
      action_id: string;
      completion: number;
      performed_on: string | null;
      created_at: string;
    }>;
    const latest = new Map<string, { completionFraction: number; performedOn: string | null; submittedAt: string }>();
    for (const row of rows) {
      if (!latest.has(row.action_id)) {
        latest.set(row.action_id, {
          completionFraction: Number(row.completion),
          performedOn: row.performed_on === null ? null : String(row.performed_on),
          submittedAt: String(row.created_at),
        });
      }
    }
    return Object.fromEntries(uniqueIds.map(id => [id, latest.get(id) ?? {
      completionFraction: null,
      performedOn: null,
      submittedAt: null,
    }]));
  });
}

export function getLatestActionCompletionByIds(actionIds: string[]): Record<string, number | null> {
  const meta = getLatestActionFeedbackMetaByIds(actionIds);
  return Object.fromEntries(Object.entries(meta).map(([id, item]) => [id, item.completionFraction]));
}

export function getActionRecord(actionId: string) {
  const feedback = getActionFeedbackForAction(actionId);
  return withDatabase(database => {
    const goalsById = loadGoalLookupFromDatabase(database);
    const current = findConfirmedPlannedActionInDatabase(database, actionId);
    const latestRow = database.prepare(`SELECT f.action_snapshot_json, k.kind AS unplanned_kind
      FROM v2_action_feedback f
      LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
      WHERE f.user_id=? AND f.action_id=? AND (k.kind IS NULL OR k.kind='action')
      ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1`).get(currentUserId(), actionId) as {
      action_snapshot_json: string;
      unplanned_kind: string | null;
    } | undefined;

    if (!current && !latestRow) {
      throw new GoalDraftError('找不到已确认规划或已记录的行动', 404);
    }

    const baseAction = current ?? (JSON.parse(latestRow!.action_snapshot_json) as ConfirmedPlannedAction);
    const source: 'planned' | 'unplanned' = current
      ? 'planned'
      : latestRow?.unplanned_kind === 'action'
        ? 'unplanned'
        : 'planned';
    const scheduledDate = source === 'planned' ? baseAction.date : null;
    const latestFeedback = feedback.at(-1) ?? null;
    const performedOn = source === 'unplanned'
      ? (latestFeedback?.performedOn ?? baseAction.date ?? null)
      : (latestFeedback?.performedOn ?? null);
    const submittedAt = latestFeedback?.submittedAt ?? null;
    const completionFraction = latestFeedback?.assessment.completion ?? null;
    const goals = buildGoalsForAction(baseAction.goalIds, baseAction.attributeIds, goalsById);

    const enrichedAction = {
      id: baseAction.id,
      actionId: baseAction.id,
      title: baseAction.title,
      description: baseAction.description,
      source,
      scheduledDate,
      performedOn,
      submittedAt,
      goals,
      goalIds: baseAction.goalIds,
      attributeIds: baseAction.attributeIds,
      ...(baseAction.weekStarts?.length ? { weekStarts: baseAction.weekStarts } : {}),
      completionFraction,
      completion: completionFraction,
    };

    return {
      ...enrichedAction,
      action: enrichedAction,
      feedback,
    };
  });
}

export function listUnplannedActionsForCalendar(startDate: string, endDate: string): UnplannedCalendarAction[] {
  return withDatabase(database => {
    const rows = database.prepare(`SELECT f.action_snapshot_json, f.performed_on, f.created_at, f.completion
      FROM v2_action_feedback f
      JOIN v2_unplanned_action_kinds k ON k.feedback_id=f.id
      WHERE f.user_id=? AND k.kind='action' AND f.performed_on>=? AND f.performed_on<=?
      ORDER BY f.performed_on, f.created_at, f.rowid`).all(currentUserId(), startDate, endDate) as Array<{
      action_snapshot_json: string;
      performed_on: string;
      created_at: string;
      completion: number;
    }>;
    return rows.map(row => ({
      action: JSON.parse(row.action_snapshot_json) as ConfirmedPlannedAction,
      performedOn: String(row.performed_on),
      submittedAt: String(row.created_at),
      completionFraction: Number(row.completion),
    }));
  });
}

/** Returns unplanned actions and miscellaneous records that actually occurred in a given review week. */
export function listUnplannedItemsForReview(startDate: string, endDate: string) {
  return withDatabase(database => {
    const rows = database.prepare(`SELECT f.id,f.action_id,f.action_snapshot_json,f.message,f.performed_on,f.completion,f.confidence,f.reply,f.created_at,k.kind
      FROM v2_action_feedback f JOIN v2_unplanned_action_kinds k ON k.feedback_id=f.id
      WHERE f.user_id=? AND f.performed_on>=? AND f.performed_on<=? ORDER BY f.performed_on,f.created_at,f.id`).all(currentUserId(), startDate, endDate) as Array<Record<string, unknown>>;
    return rows.map(row => ({
      kind: String(row.kind) as 'action' | 'misc',
      action: row.kind === 'action' ? JSON.parse(String(row.action_snapshot_json)) as ConfirmedPlannedAction : null,
      feedback: {
        id: String(row.id),
        actionId: row.kind === 'action' ? String(row.action_id) : null,
        message: String(row.message),
        performedOn: String(row.performed_on),
        submittedAt: String(row.created_at),
        assessment: { completion: Number(row.completion), confidence: Number(row.confidence), reply: String(row.reply) },
      },
    }));
  });
}

function validPerformedOn(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new GoalDraftError('实际发生日期必须使用 YYYY-MM-DD。', 400);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new GoalDraftError('实际发生日期无效。', 400);
  return value;
}

function validateActionContext(action: ConfirmedPlannedAction): StoredActionContext {
  const goals = action.goalIds.map(goalId => getEnabledGoal(goalId));
  const attributeOwner = new Map(goals.flatMap(goal => goal.attributes.map(attribute => [attribute.id, goal.id] as const)));
  if (!action.attributeIds.length || action.attributeIds.some(attributeId => !attributeOwner.has(attributeId)
    || !action.goalIds.includes(attributeOwner.get(attributeId)!))) {
    throw new GoalDraftError('规划行动的目标属性关联无效，无法安全评估。', 409);
  }
  return { action, goals };
}

function requestFingerprint(mode: 'planned' | 'unplanned', actionId: string | null, message: string, performedOn: string | null) {
  return createHash('sha256').update(JSON.stringify({ mode, actionId, message, performedOn })).digest('hex');
}

function currentCumulative(database: DatabaseSync, actionId: string, attributeId: string): number {
  const row = database.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM v2_attribute_contributions WHERE user_id=? AND action_id=? AND attribute_id=?')
    .get(currentUserId(), actionId, attributeId) as { total: number };
  return Number(row.total);
}

function actionIdNotNullColumn(database: DatabaseSync): boolean {
  const columns = database.prepare('PRAGMA table_info(v2_action_feedback)').all() as Array<{ name: string; notnull: number }>;
  return columns.some(column => column.name === 'action_id' && column.notnull === 1);
}

function findCachedFeedback(idempotencyKey: string, fingerprint: string) {
  return withDatabase(database => {
    const row = readFeedbackRowByKey(database, idempotencyKey);
    if (!row) return null;
    if (String(row.request_fingerprint) !== fingerprint) {
      throw new GoalDraftError('重试标识已用于不同的反馈内容。', 409);
    }
    return { ...feedbackResponsePayload(mapFeedback(database, row)), idempotent: true };
  });
}

async function submitPlannedFeedbackInternal(input: {
  actionId: string;
  message: string;
  idempotencyKey: string;
  performedOn: string | null;
}) {
  const { actionId, message, idempotencyKey, performedOn } = input;
  const fingerprint = requestFingerprint('planned', actionId, message, performedOn);
  const cached = findCachedFeedback(idempotencyKey, fingerprint);
  if (cached) return cached;

  const action = getConfirmedPlannedAction(actionId);
  if (!action) throw new GoalDraftError('只能反馈已确认每周规划中的行动。', 404);
  const context = validateActionContext(action);
  const priorCumulativeContributions = withDatabase(database => Object.fromEntries(action.attributeIds.map(attributeId => [
    attributeId, currentCumulative(database, actionId, attributeId),
  ])));
  const assessment = await proposeActionAssessment({ action, goals: context.goals, message, performedOn, priorCumulativeContributions });

  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const concurrent = readFeedbackRowByKey(database, idempotencyKey);
      if (concurrent) {
        if (String(concurrent.request_fingerprint) !== fingerprint) {
          throw new GoalDraftError('重试标识已用于不同的反馈内容。', 409);
        }
        const feedback = mapFeedback(database, concurrent);
        database.exec('COMMIT');
        return { ...feedbackResponsePayload(feedback), idempotent: true };
      }
      const latestAction = findConfirmedPlannedActionInDatabase(database, actionId);
      if (!latestAction || JSON.stringify(latestAction) !== JSON.stringify(action)) {
        throw new GoalDraftError('行动规划已变化，请重新读取后提交反馈。', 409);
      }
      const staleContributionContext = action.attributeIds.some(attributeId =>
        currentCumulative(database, actionId, attributeId) !== priorCumulativeContributions[attributeId]);
      if (staleContributionContext) {
        throw new GoalDraftError('行动贡献在评估期间已更新，请重试以重新评估。', 409);
      }
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      database.prepare(`INSERT INTO v2_action_feedback
        (id,user_id,idempotency_key,request_fingerprint,action_id,action_snapshot_json,message,performed_on,completion,confidence,reply,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, currentUserId(), idempotencyKey, fingerprint, actionId, JSON.stringify(action), message,
        performedOn, assessment.completion, assessment.confidence, assessment.reply, createdAt);

      const contributionByAttribute = new Map(assessment.contributions.map(item => [item.attributeId, item.amount]));
      for (const [attributeId, baseAmount] of contributionByAttribute) {
        const goalId = context.goals.find(goal => goal.attributes.some(attribute => attribute.id === attributeId))?.id;
        if (!goalId || !action.attributeIds.includes(attributeId)) throw new GoalDraftError('Agent 返回了不属于该行动的目标属性贡献。', 502);
        const prior = currentCumulative(database, actionId, attributeId);
        const cumulativeTarget = baseAmount * assessment.completion * assessment.confidence;
        const amount = Math.max(0, cumulativeTarget - prior);
        if (amount <= 0) continue;
        const cumulativeAmount = prior + amount;
        database.prepare(`INSERT INTO v2_attribute_contributions
          (id,user_id,feedback_id,action_id,goal_id,attribute_id,amount,cumulative_amount,created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(randomUUID(), currentUserId(), id, actionId, goalId, attributeId, amount, cumulativeAmount, createdAt);
        database.prepare('UPDATE v2_goal_attributes SET progress=progress+? WHERE id=? AND goal_id=? AND user_id=?').run(amount, attributeId, goalId, currentUserId());
      }
      const row = database.prepare(`SELECT f.*, NULL AS unplanned_kind FROM v2_action_feedback f WHERE f.user_id=? AND f.id=?`).get(currentUserId(), id) as Record<string, unknown>;
      const feedback = mapFeedback(database, row);
      database.exec('COMMIT');
      return { ...feedbackResponsePayload(feedback), idempotent: false };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

async function submitUnplannedFeedbackInternal(input: {
  message: string;
  idempotencyKey: string;
  performedOn: string;
}) {
  const { message, idempotencyKey, performedOn } = input;
  const fingerprint = requestFingerprint('unplanned', null, message, performedOn);
  const cached = findCachedFeedback(idempotencyKey, fingerprint);
  if (cached) return cached;

  const actionId = randomUUID();
  const goals = listEnabledGoals();
  const candidate: ConfirmedPlannedAction = {
    id: actionId,
    title: message.trim().slice(0, 100),
    description: message,
    date: performedOn,
    goalIds: goals.map(goal => goal.id),
    attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
    weekStarts: [],
  };

  const assessment = await proposeActionAssessment({
    action: candidate,
    goals,
    message,
    performedOn,
    priorCumulativeContributions: {},
    unplanned: true,
  });
  const contributingAssessments = assessment.contributions.filter(item =>
    item.amount * assessment.completion * assessment.confidence > 0);
  const dbKind = contributingAssessments.length ? 'action' : 'misc';

  return withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const concurrent = readFeedbackRowByKey(database, idempotencyKey);
      if (concurrent) {
        if (String(concurrent.request_fingerprint) !== fingerprint) {
          throw new GoalDraftError('重试标识已用于不同的反馈内容。', 409);
        }
        const feedback = mapFeedback(database, concurrent);
        database.exec('COMMIT');
        return { ...feedbackResponsePayload(feedback), idempotent: true };
      }
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      const contributedAttributeIds = contributingAssessments.map(item => item.attributeId);
      const storedActionId = dbKind === 'action' ? actionId : (actionIdNotNullColumn(database) ? '' : null);
      const snapshot = dbKind === 'action'
        ? {
            ...candidate,
            goalIds: goals.filter(goal => goal.attributes.some(attribute => contributedAttributeIds.includes(attribute.id))).map(goal => goal.id),
            attributeIds: contributedAttributeIds,
          }
        : {
            id: null,
            title: message.trim().slice(0, 100),
            description: message,
            date: performedOn,
            goalIds: [],
            attributeIds: [],
            weekStarts: [],
          };

      database.prepare(`INSERT INTO v2_action_feedback
        (id,user_id,idempotency_key,request_fingerprint,action_id,action_snapshot_json,message,performed_on,completion,confidence,reply,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, currentUserId(), idempotencyKey, fingerprint, storedActionId, JSON.stringify(snapshot), message,
        performedOn, assessment.completion, assessment.confidence, assessment.reply, createdAt,
      );
      database.prepare('INSERT INTO v2_unplanned_action_kinds(user_id,feedback_id,kind) VALUES (?,?,?)').run(currentUserId(), id, dbKind);

      if (dbKind === 'action') {
        for (const contribution of contributingAssessments) {
          const owner = goals.find(goal => goal.attributes.some(attribute => attribute.id === contribution.attributeId));
          if (!owner) throw new GoalDraftError('Agent 返回了无效的目标属性。', 502);
          const amount = contribution.amount * assessment.completion * assessment.confidence;
          if (amount <= 0) continue;
          database.prepare(`INSERT INTO v2_attribute_contributions
            (id,user_id,feedback_id,action_id,goal_id,attribute_id,amount,cumulative_amount,created_at)
            VALUES (?,?,?,?,?,?,?,?,?)`)
            .run(randomUUID(), currentUserId(), id, actionId, owner.id, contribution.attributeId, amount, amount, createdAt);
          database.prepare('UPDATE v2_goal_attributes SET progress=progress+? WHERE id=? AND goal_id=?')
            .run(amount, contribution.attributeId, owner.id);
        }
      }

      const row = database.prepare(`SELECT f.*, k.kind AS unplanned_kind
        FROM v2_action_feedback f
        LEFT JOIN v2_unplanned_action_kinds k ON k.feedback_id = f.id
        WHERE f.user_id=? AND f.id=?`).get(currentUserId(), id) as Record<string, unknown>;
      const feedback = mapFeedback(database, row);
      database.exec('COMMIT');
      return { ...feedbackResponsePayload(feedback), idempotent: false };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}

export async function submitActionFeedback(input: {
  actionId?: unknown;
  message: unknown;
  idempotencyKey: unknown;
  performedOn?: unknown;
}) {
  if (typeof input.message !== 'string' || !input.message.trim()) {
    throw new GoalDraftError('请填写行动反馈。', 400);
  }
  if (typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim() || input.idempotencyKey.trim().length > 200) {
    throw new GoalDraftError('请提供有效的重试标识。', 400);
  }
  const message = input.message;
  const idempotencyKey = input.idempotencyKey.trim();
  const parsedPerformedOn = validPerformedOn(input.performedOn);

  if (input.actionId === undefined || input.actionId === null) {
    return submitUnplannedFeedbackInternal({
      message,
      idempotencyKey,
      performedOn: parsedPerformedOn ?? currentShanghaiDate(),
    });
  }

  if (typeof input.actionId !== 'string' || !input.actionId.trim()) {
    throw new GoalDraftError('行动标识必须为非空字符串。', 400);
  }

  return submitPlannedFeedbackInternal({
    actionId: input.actionId.trim(),
    message,
    idempotencyKey,
    performedOn: parsedPerformedOn,
  });
}
