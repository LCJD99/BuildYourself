import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { GoalDraftError, listEnabledGoals } from './goal-drafts-v2';
import { openDatabase } from './store';
import { currentUserId } from './user-context';
import { getLatestActionCompletionByIds, getActionFeedbackForAction, listUnplannedItemsForReview } from './action-feedback-v2';
import {
  currentWeekStart,
  getConfirmedWeeklyPlanForWeek,
  getLatestWeeklyPlanForWeek,
  getWeeklyPlanByWeekStart,
  saveWeeklyPlanDraft,
  validateWeeklyPlanProposal,
} from './weekly-plans-v2';
import { proposeNextWeekPlanFromReview, proposeWeeklyReviewSummary } from './weekly-review-agent';

export type V2WeeklyReviewStatus = 'awaiting_feedback' | 'draft_generated';

export type V2WeeklyReview = {
  id: string;
  weekStart: string;
  status: V2WeeklyReviewStatus;
  summary: string;
  weekFeedback: string | null;
  nextWeekFeedback: string | null;
  nextWeekStart: string;
  planId: string | null;
  revision: number | null;
  canSubmitFeedback: boolean;
  createdAt: string;
  updatedAt: string;
};

function createReviewsTable(database: DatabaseSync, tableName = 'v2_weekly_reviews') {
  database.exec(`CREATE TABLE IF NOT EXISTS ${tableName} (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    week_start TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('awaiting_feedback', 'draft_generated')),
    summary TEXT NOT NULL,
    week_feedback TEXT,
    next_week_feedback TEXT,
    next_week_start TEXT NOT NULL,
    plan_id TEXT,
    revision INTEGER,
    request_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(user_id, week_start)
  )`);
}

function ensureSchema(database: DatabaseSync) {
  const existing = database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='v2_weekly_reviews'").get() as { sql: string } | undefined;
  if (!existing) {
    createReviewsTable(database);
    return;
  }

  const columns = database.prepare('PRAGMA table_info(v2_weekly_reviews)').all() as Array<{ name: string; notnull: number }>;
  const legacyNotNull = new Set(['week_feedback', 'next_week_feedback', 'plan_id', 'revision']);
  const needsRebuild = columns.some(column => legacyNotNull.has(column.name) && column.notnull === 1);

  if (needsRebuild) {
    const columnNames = new Set(columns.map(column => column.name));
    const idExpr = columnNames.has('id') ? 'COALESCE(id, week_start)' : 'week_start';
    const statusExpr = columnNames.has('status')
      ? "COALESCE(status, CASE WHEN plan_id IS NOT NULL AND plan_id != '' THEN 'draft_generated' ELSE 'awaiting_feedback' END)"
      : "CASE WHEN plan_id IS NOT NULL AND plan_id != '' THEN 'draft_generated' ELSE 'awaiting_feedback' END";
    const nextWeekExpr = columnNames.has('next_week_start') ? "COALESCE(next_week_start, date(week_start, '+7 days'))" : "date(week_start, '+7 days')";
    const updatedAtExpr = columnNames.has('updated_at') ? 'COALESCE(updated_at, created_at)' : 'created_at';

    database.exec('BEGIN IMMEDIATE');
    try {
      createReviewsTable(database, 'v2_weekly_reviews_next');
      database.prepare(`INSERT INTO v2_weekly_reviews_next
        (user_id, id, week_start, status, summary, week_feedback, next_week_feedback, next_week_start, plan_id, revision, request_id, created_at, updated_at)
        SELECT ?, ${idExpr}, week_start, ${statusExpr}, summary, NULLIF(week_feedback, ''), NULLIF(next_week_feedback, ''), ${nextWeekExpr}, NULLIF(plan_id, ''), revision, request_id, created_at, ${updatedAtExpr}
        FROM v2_weekly_reviews`).run('');
      database.exec('DROP TABLE v2_weekly_reviews; ALTER TABLE v2_weekly_reviews_next RENAME TO v2_weekly_reviews; COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
    return;
  }

  const columnNames = new Set(columns.map(column => column.name));
  if (!columnNames.has('user_id')) database.exec("ALTER TABLE v2_weekly_reviews ADD COLUMN user_id TEXT NOT NULL DEFAULT ''");
  if (!columnNames.has('id')) {
    database.exec("ALTER TABLE v2_weekly_reviews ADD COLUMN id TEXT NOT NULL DEFAULT ''");
    database.exec("UPDATE v2_weekly_reviews SET id=week_start WHERE id=''");
  }
  if (!columnNames.has('status')) {
    database.exec("ALTER TABLE v2_weekly_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'awaiting_feedback'");
    database.exec("UPDATE v2_weekly_reviews SET status='draft_generated' WHERE plan_id IS NOT NULL AND plan_id != ''");
  }
  if (!columnNames.has('next_week_start')) {
    database.exec("ALTER TABLE v2_weekly_reviews ADD COLUMN next_week_start TEXT NOT NULL DEFAULT ''");
    database.exec("UPDATE v2_weekly_reviews SET next_week_start=date(week_start, '+7 days') WHERE next_week_start=''");
  }
  if (!columnNames.has('updated_at')) {
    database.exec("ALTER TABLE v2_weekly_reviews ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
    database.exec("UPDATE v2_weekly_reviews SET updated_at=created_at WHERE updated_at=''");
  }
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

function validWeek(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1;
}

function nextWeek(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

function lastDayOfWeek(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 6);
  return date.toISOString().slice(0, 10);
}

function read(database: DatabaseSync, weekStart: string): V2WeeklyReview | null {
  const row = database.prepare('SELECT * FROM v2_weekly_reviews WHERE user_id=? AND week_start=?').get(currentUserId(), weekStart) as Record<string, unknown> | undefined;
  if (!row) return null;
  const status: V2WeeklyReviewStatus = String(row.status) === 'draft_generated' ? 'draft_generated' : 'awaiting_feedback';
  return {
    id: String(row.id || weekStart),
    weekStart,
    status,
    summary: String(row.summary),
    weekFeedback: row.week_feedback === null || row.week_feedback === undefined ? null : String(row.week_feedback),
    nextWeekFeedback: row.next_week_feedback === null || row.next_week_feedback === undefined ? null : String(row.next_week_feedback),
    nextWeekStart: String(row.next_week_start || nextWeek(weekStart)),
    planId: row.plan_id === null || row.plan_id === undefined || row.plan_id === '' ? null : String(row.plan_id),
    revision: row.revision === null || row.revision === undefined ? null : Number(row.revision),
    canSubmitFeedback: status === 'awaiting_feedback',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at || row.created_at),
  };
}

function loadWeekReviewContext(weekStart: string) {
  const currentPlan = getConfirmedWeeklyPlanForWeek(weekStart);
  if (!currentPlan) throw new GoalDraftError('本周没有已确认的每周规划，无法复盘。', 409);
  const goals = listEnabledGoals();
  if (!goals.length) throw new GoalDraftError('没有已启用目标，无法复盘。', 409);
  const completions = getLatestActionCompletionByIds(currentPlan.actions.map(action => action.id));
  const priorFeedback = currentPlan.actions.flatMap(action => getActionFeedbackForAction(action.id));
  const unplannedItems = listUnplannedItemsForReview(weekStart, lastDayOfWeek(weekStart));
  return { currentPlan, goals, completions, priorFeedback, unplannedItems };
}

function normalizeFeedbackInput(input: {
  weekFeedback?: unknown;
  nextWeekFeedback?: unknown;
}): { weekFeedback: string; nextWeekFeedback: string; userMessage: string } {
  for (const [field, value] of [['weekFeedback', input.weekFeedback], ['nextWeekFeedback', input.nextWeekFeedback]] as const) {
    if (value !== undefined && value !== null && typeof value !== 'string') {
      throw new GoalDraftError(`${field} 必须是文本。`, 400);
    }
  }
  const weekFeedback = typeof input.weekFeedback === 'string' && input.weekFeedback.trim() ? input.weekFeedback.trim() : '无';
  const nextWeekFeedback = typeof input.nextWeekFeedback === 'string' && input.nextWeekFeedback.trim() ? input.nextWeekFeedback.trim() : '无';
  return { weekFeedback, nextWeekFeedback, userMessage: `${weekFeedback}\n${nextWeekFeedback}` };
}

export function getWeeklyReview(weekStart: string) {
  if (!validWeek(weekStart)) throw new GoalDraftError('周起始日期必须是有效的星期一。', 400);
  const review = withDatabase(database => {
    const row = read(database, weekStart);
    if (!row) throw new GoalDraftError('找不到该周复盘。', 404);
    return row;
  });
  const nextWeekPlan = review.planId ? getWeeklyPlanByWeekStart(review.nextWeekStart) : null;
  return {
    id: review.id,
    weekStart: review.weekStart,
    status: review.status,
    summary: review.summary,
    weekFeedback: review.weekFeedback,
    nextWeekFeedback: review.nextWeekFeedback,
    nextWeekStart: review.nextWeekStart,
    planId: review.planId,
    revision: review.revision,
    canSubmitFeedback: review.canSubmitFeedback,
    review,
    nextWeekPlan,
  };
}

export async function createWeeklyReview(input: { weekStart: unknown }) {
  if (!validWeek(input.weekStart)) throw new GoalDraftError('周起始日期必须是有效的星期一。', 400);
  const weekStart = input.weekStart;
  const { currentPlan, goals, completions, priorFeedback, unplannedItems } = loadWeekReviewContext(weekStart);
  const nextWeekStart = nextWeek(weekStart);
  const requestId = randomUUID();
  const proposal = await proposeWeeklyReviewSummary({
    weekStart,
    goals,
    weekActions: currentPlan.actions,
    unplannedItems,
    completions,
    priorFeedback,
  });

  const review = withDatabase(database => {
    const existing = read(database, weekStart);
    const now = new Date().toISOString();
    const id = existing?.id ?? randomUUID();
    const createdAt = existing?.createdAt ?? now;
    database.prepare(`INSERT INTO v2_weekly_reviews
      (user_id, id, week_start, status, summary, week_feedback, next_week_feedback, next_week_start, plan_id, revision, request_id, created_at, updated_at)
      VALUES (?, ?, ?, 'awaiting_feedback', ?, NULL, NULL, ?, NULL, NULL, ?, ?, ?)
      ON CONFLICT(user_id,week_start) DO UPDATE SET
        status='awaiting_feedback',
        summary=excluded.summary,
        week_feedback=NULL,
        next_week_feedback=NULL,
        next_week_start=excluded.next_week_start,
        plan_id=NULL,
        revision=NULL,
        request_id=excluded.request_id,
        updated_at=excluded.updated_at`)
      .run(currentUserId(), id, weekStart, proposal.summary, nextWeekStart, requestId, createdAt, now);
    return read(database, weekStart)!;
  });

  return {
    id: review.id,
    weekStart: review.weekStart,
    status: review.status,
    summary: review.summary,
    nextWeekStart: review.nextWeekStart,
    canSubmitFeedback: review.canSubmitFeedback,
    review,
  };
}

export async function submitWeeklyReviewFeedback(
  weekStart: string,
  input: { weekFeedback?: unknown; nextWeekFeedback?: unknown },
) {
  if (!validWeek(weekStart)) throw new GoalDraftError('周起始日期必须是有效的星期一。', 400);
  const { weekFeedback, nextWeekFeedback, userMessage } = normalizeFeedbackInput(input);
  const existingReview = withDatabase(database => read(database, weekStart));
  if (!existingReview) throw new GoalDraftError('找不到该周复盘，请先生成本周总结。', 404);

  const { currentPlan, goals, completions, priorFeedback, unplannedItems } = loadWeekReviewContext(weekStart);
  const nextWeekStart = nextWeek(weekStart);
  const nextWeekPlan = getLatestWeeklyPlanForWeek(nextWeekStart);
  const expectedRevision = nextWeekPlan?.revision ?? 0;

  const incomplete = currentPlan.actions
    .filter(action => (completions[action.id] ?? 0) < 1)
    .map(action => ({ ...action, date: nextWeekStart }));
  const priorNextWeekActions = nextWeekPlan?.actions ?? [];
  const planningById = new Map(priorNextWeekActions.map(action => [action.id, action]));
  for (const action of incomplete) {
    if (!planningById.has(action.id)) planningById.set(action.id, action);
  }
  const planningActions = [...planningById.values()];

  const proposal = await proposeNextWeekPlanFromReview({
    weekStart,
    nextWeekStart,
    summary: existingReview.summary,
    weekFeedback,
    nextWeekFeedback,
    goals,
    weekActions: currentPlan.actions,
    unplannedItems,
    currentActions: planningActions,
    completions,
    priorFeedback,
  });

  const proposedIds = new Set(proposal.actions.flatMap(action => action.operation === 'update' && action.id ? [action.id] : []));
  for (const action of incomplete) {
    if (!proposedIds.has(action.id)) proposal.actions.push({ ...action, operation: 'update' });
  }
  const actions = validateWeeklyPlanProposal({ weekStart: nextWeekStart, goals, actions: proposal.actions, previous: planningActions });
  for (const action of incomplete) {
    if (!actions.some(candidate => candidate.id === action.id)) {
      throw new GoalDraftError('下周草稿必须保留所有未完成行动的原 ID。', 502);
    }
  }

  const plan = saveWeeklyPlanDraft({
    weekStart: nextWeekStart,
    expectedRevision,
    actions,
    goals,
    reply: proposal.reply,
    userMessage,
  });

  const review = withDatabase(database => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const now = new Date().toISOString();
      const result = database.prepare(`UPDATE v2_weekly_reviews
        SET status='draft_generated', week_feedback=?, next_week_feedback=?, next_week_start=?, plan_id=?, revision=?, updated_at=?
        WHERE user_id=? AND week_start=?`)
        .run(weekFeedback, nextWeekFeedback, nextWeekStart, plan.id, plan.revision, now, currentUserId(), weekStart);
      if (Number(result.changes) !== 1) throw new GoalDraftError('找不到该周复盘。', 404);
      const updated = read(database, weekStart)!;
      database.exec('COMMIT');
      return updated;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });

  const nextWeekPlanSnapshot = getWeeklyPlanByWeekStart(nextWeekStart);
  return {
    nextWeekStart,
    planId: plan.id,
    revision: plan.revision,
    review,
    nextWeekPlan: nextWeekPlanSnapshot,
  };
}

export function currentReviewWeekStart() { return currentWeekStart(); }
