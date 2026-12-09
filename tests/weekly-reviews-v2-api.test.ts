vi.mock('../lib/pi-config', async importOriginal => ({ ...await importOriginal<typeof import('../lib/pi-config')>(), requireService: () => {} }));
vi.mock('../lib/auth', async importOriginal => ({ ...await importOriginal<typeof import('../lib/auth')>(), requireApiUser: async () => ({ id: 'test-user', username: 'test-user' }) }));
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { POST as createGoalDraft } from '../app/api/v2/goal-drafts/route';
import { POST as confirmGoalDraft } from '../app/api/v2/goal-drafts/[id]/confirm/route';
import { POST as createReview } from '../app/api/v2/weekly-reviews/route';
import { GET as readReview } from '../app/api/v2/weekly-reviews/[weekStart]/route';
import { POST as submitReviewFeedback } from '../app/api/v2/weekly-reviews/[weekStart]/feedback/route';
import { GET as readWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/route';
import { POST as editWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/draft/messages/route';
import { POST as confirmWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/draft/confirm/route';
import { POST as submitActionFeedback } from '../app/api/v2/action-feedback/route';
import { getGoalAttributeContributions } from '../lib/action-feedback-v2';
import { getEnabledGoal } from '../lib/goal-drafts-v2';
import { runWithUser } from '../lib/user-context';

const { proposeGoalDraft, proposeWeeklyPlan, proposeWeeklyReviewSummary, proposeNextWeekPlanFromReview, proposeActionAssessment } = vi.hoisted(() => ({
  proposeGoalDraft: vi.fn(),
  proposeWeeklyPlan: vi.fn(),
  proposeWeeklyReviewSummary: vi.fn(),
  proposeNextWeekPlanFromReview: vi.fn(),
  proposeActionAssessment: vi.fn(),
}));
vi.mock('../lib/goal-draft-agent', () => ({ proposeGoalDraft }));
vi.mock('../lib/weekly-plan-agent', () => ({ proposeWeeklyPlan }));
vi.mock('../lib/weekly-review-agent', () => ({ proposeWeeklyReviewSummary, proposeNextWeekPlanFromReview }));
vi.mock('../lib/action-feedback-agent', () => ({ proposeActionAssessment }));

const directory = mkdtempSync(join(tmpdir(), 'buildyourself-v2-weekly-reviews-'));
const params = (weekStart: string) => ({ params: Promise.resolve({ weekStart }) });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-24T04:00:00.000Z'));
  process.env.BUILDYOURSELF_DB = join(directory, `${randomUUID()}.sqlite`);
  proposeGoalDraft.mockReset().mockResolvedValue({
    reply: '可以开始。',
    draft: {
      title: '学习英语',
      description: '可以用英语介绍项目',
      constraints: { status: 'confirmed', items: [] },
      attributes: [{ name: '口语', description: '表达能力' }],
      clarifyingQuestions: [],
    },
  });
  proposeWeeklyPlan.mockReset().mockImplementation(async ({
    goals,
    currentPlan,
    message,
  }: {
    goals: Array<{ id: string; attributes: Array<{ id: string }> }>;
    currentPlan: { actions: Array<{ id: string; title: string; description: string; date: string; goalIds: string[]; attributeIds: string[] }> } | null;
    message?: string;
  }) => ({
    reply: '本周安排已生成。',
    actions: currentPlan
      ? currentPlan.actions.map(action => ({ ...action, operation: 'update', date: message ? '2026-12-01' : action.date }))
      : [{
          operation: 'add',
          title: '练习英文介绍',
          description: '准备一个项目介绍',
          date: '2026-11-25',
          goalIds: goals.map(goal => goal.id),
          attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
        }],
  }));
  proposeWeeklyReviewSummary.mockReset().mockResolvedValue({ summary: '本周完成了项目介绍初稿，并有额外口语练习与桌面整理杂项。' });
  proposeNextWeekPlanFromReview.mockReset().mockImplementation(async ({
    currentActions,
  }: {
    currentActions: Array<{ id: string; title: string; goalIds: string[]; attributeIds: string[] }>;
  }) => ({
    reply: '已结合你的意见生成下周规划。',
    actions: currentActions.map(action => ({ ...action, operation: 'update', description: '继续练习项目介绍', date: '2026-11-30' })),
  }));
  proposeActionAssessment.mockReset().mockResolvedValue({ completion: 0.5, confidence: 0.8, reply: '继续保持。', contributions: [] });
});
afterEach(() => vi.useRealTimers());
afterAll(() => rmSync(directory, { recursive: true, force: true }));

async function enableGoal() {
  const response = await createGoalDraft(new Request('http://localhost/api/v2/goal-drafts', {
    method: 'POST',
    body: JSON.stringify({ message: '我想学英语' }),
  }));
  const { draft } = await response.clone().json();
  expect(response.status, JSON.stringify(await response.clone().json())).toBe(201);
  const confirmed = await confirmGoalDraft(
    new Request('http://localhost/api/v2/goal-drafts/id/confirm', {
      method: 'POST',
      body: JSON.stringify({ revision: draft.revision }),
    }),
    { params: Promise.resolve({ id: draft.id }) },
  );
  const result = await confirmed.json();
  await confirmWeeklyPlan(
    new Request(`http://localhost/api/v2/weekly-plans/${result.weeklyPlanGeneration.plan.weekStart}/draft/confirm`, {
      method: 'POST',
      body: JSON.stringify({ revision: result.weeklyPlanGeneration.plan.revision }),
    }),
    params(result.weeklyPlanGeneration.plan.weekStart),
  );
  return { goal: result.goal, weekStart: result.weeklyPlanGeneration.plan.weekStart };
}

describe('v0.2 两步式周复盘 HTTP API', () => {
  it('允许不填写复盘意见并生成下周草稿', async () => {
    const { weekStart } = await enableGoal();
    const summary = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ weekStart }),
    }));
    expect(summary.status).toBe(201);
    const response = await submitReviewFeedback(new Request(`http://localhost/api/v2/weekly-reviews/${weekStart}/feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
    }), params(weekStart));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.review).toMatchObject({ weekFeedback: '无', nextWeekFeedback: '无', status: 'draft_generated' });
    expect(proposeNextWeekPlanFromReview.mock.calls[0][0]).toMatchObject({ weekFeedback: '无', nextWeekFeedback: '无' });
  });

  it('先生成并保存本周总结，再提交复盘意见生成下周规划草稿并交由周规划接口调整确认', async () => {
    const { weekStart } = await enableGoal();
    const current = await readWeeklyPlan(new Request('http://localhost'), params(weekStart));
    const currentPlan = await current.json();
    const originalAction = currentPlan.activePlan.actions[0];
    const goal = runWithUser({ id: 'test-user', username: 'test-user' }, () => getEnabledGoal(originalAction.goalIds[0]));

    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.5,
      confidence: 0.8,
      reply: '完成了一半。',
      contributions: [{ attributeId: goal.attributes[0].id, amount: 0.8 }],
    });
    const firstFeedback = await submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId: originalAction.id, message: '我完成了一半。', idempotencyKey: 'week-one-feedback' }),
    }));
    expect(firstFeedback.status).toBe(201);

    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.5,
      confidence: 0.8,
      reply: '这项计划外行动有帮助。',
      contributions: [{ attributeId: goal.attributes[0].id, amount: 0.4 }],
    });
    const unplanned = await submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '额外练习英文对话。', performedOn: '2026-11-27', idempotencyKey: 'unplanned-practice' }),
    }));
    expect((await unplanned.json()).kind).toBe('unplanned_action');

    proposeActionAssessment.mockResolvedValueOnce({
      completion: 1,
      confidence: 1,
      reply: '已记录杂项。',
      contributions: [],
    });
    const miscellaneous = await submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '整理了桌面。', performedOn: '2026-11-27', idempotencyKey: 'unplanned-misc' }),
    }));
    expect((await miscellaneous.json()).kind).toBe('misc');

    // Step 1: POST /api/v2/weekly-reviews generates summary only and does NOT create next week draft
    const summaryResponse = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-23' }),
    }));
    expect(summaryResponse.status, JSON.stringify(await summaryResponse.clone().json())).toBe(201);
    const summaryResult = await summaryResponse.json();
    expect(summaryResult).toMatchObject({
      id: expect.any(String),
      weekStart: '2026-11-23',
      status: 'awaiting_feedback',
      summary: '本周完成了项目介绍初稿，并有额外口语练习与桌面整理杂项。',
      nextWeekStart: '2026-11-30',
      canSubmitFeedback: true,
    });
    expect(proposeWeeklyReviewSummary).toHaveBeenCalledOnce();
    expect(proposeWeeklyReviewSummary.mock.calls[0][0].unplannedItems.map((item: { kind: string }) => item.kind).sort()).toEqual(['action', 'misc']);
    expect(proposeNextWeekPlanFromReview).not.toHaveBeenCalled();

    const nextWeekBeforeFeedback = await (await readWeeklyPlan(new Request('http://localhost'), params('2026-11-30'))).json();
    expect(nextWeekBeforeFeedback.plan).toBeNull();
    expect(nextWeekBeforeFeedback.draft).toBeNull();
    expect(nextWeekBeforeFeedback.activePlan).toBeNull();

    const readBeforeFeedback = await (await readReview(new Request('http://localhost/api/v2/weekly-reviews/2026-11-23'), params('2026-11-23'))).json();
    expect(readBeforeFeedback).toMatchObject({
      id: summaryResult.id,
      weekStart: '2026-11-23',
      status: 'awaiting_feedback',
      summary: summaryResult.summary,
      weekFeedback: null,
      nextWeekFeedback: null,
      nextWeekStart: '2026-11-30',
      planId: null,
      revision: null,
      canSubmitFeedback: true,
      nextWeekPlan: null,
    });

    // Step 2: POST /api/v2/weekly-reviews/{weekStart}/feedback saves feedback & generates next week draft (not yet confirmed)
    const feedbackResponse = await submitReviewFeedback(
      new Request('http://localhost/api/v2/weekly-reviews/2026-11-23/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekFeedback: '本周工作量较大。', nextWeekFeedback: '下周请把行动分散到工作日。' }),
      }),
      params('2026-11-23'),
    );
    expect(feedbackResponse.status).toBe(200);
    const feedbackResult = await feedbackResponse.json();
    expect(proposeNextWeekPlanFromReview).toHaveBeenCalledOnce();
    expect(proposeNextWeekPlanFromReview.mock.calls[0][0]).toMatchObject({
      summary: summaryResult.summary,
      weekFeedback: '本周工作量较大。',
      nextWeekFeedback: '下周请把行动分散到工作日。',
    });
    expect(feedbackResult).toMatchObject({
      nextWeekStart: '2026-11-30',
      revision: 1,
      review: {
        id: summaryResult.id,
        weekStart: '2026-11-23',
        status: 'draft_generated',
        summary: summaryResult.summary,
        weekFeedback: '本周工作量较大。',
        nextWeekFeedback: '下周请把行动分散到工作日。',
        nextWeekStart: '2026-11-30',
        revision: 1,
        canSubmitFeedback: false,
      },
      nextWeekPlan: {
        weekStart: '2026-11-30',
        activePlan: null,
        activeRevision: null,
        draft: { revision: 1, status: 'draft' },
      },
    });
    expect(feedbackResult.nextWeekPlan.plan.actions[0]).toMatchObject({
      id: originalAction.id,
      actionId: originalAction.id,
      title: '练习英文介绍',
      date: '2026-11-30',
      scheduledDate: '2026-11-30',
    });

    // Step 3: Edit and confirm exclusively through /api/v2/weekly-plans/{nextWeekStart}/draft/*
    const editResponse = await editWeeklyPlan(
      new Request('http://localhost/api/v2/weekly-plans/2026-11-30/draft/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: feedbackResult.revision, message: '把练习安排在周二。' }),
      }),
      params('2026-11-30'),
    );
    expect(editResponse.status).toBe(200);
    const edited = await editResponse.json();
    expect(edited.plan).toMatchObject({ revision: 2, userMessage: '把练习安排在周二。' });
    expect(edited.plan.actions[0]).toMatchObject({ id: originalAction.id, date: '2026-12-01' });

    const staleConfirm = await confirmWeeklyPlan(
      new Request('http://localhost/api/v2/weekly-plans/2026-11-30/draft/confirm', {
        method: 'POST',
        body: JSON.stringify({ revision: 1 }),
      }),
      params('2026-11-30'),
    );
    expect(staleConfirm.status).toBe(409);

    const confirmed = await confirmWeeklyPlan(
      new Request('http://localhost/api/v2/weekly-plans/2026-11-30/draft/confirm', {
        method: 'POST',
        body: JSON.stringify({ revision: edited.plan.revision }),
      }),
      params('2026-11-30'),
    );
    expect(confirmed.status).toBe(200);

    const reread = await readReview(new Request('http://localhost/api/v2/weekly-reviews/2026-11-23'), params('2026-11-23'));
    expect(await reread.json()).toMatchObject({
      id: summaryResult.id,
      weekStart: '2026-11-23',
      status: 'draft_generated',
      summary: summaryResult.summary,
      weekFeedback: '本周工作量较大。',
      nextWeekFeedback: '下周请把行动分散到工作日。',
      nextWeekStart: '2026-11-30',
      planId: feedbackResult.planId,
      nextWeekPlan: {
        plan: { revision: 2, status: 'confirmed' },
        activeRevision: 2,
        draft: null,
      },
    });

    const oldPlan = await readWeeklyPlan(new Request('http://localhost'), params(weekStart));
    expect(await oldPlan.json()).toMatchObject({ activePlan: { revision: 1, status: 'confirmed' } });

    vi.setSystemTime(new Date('2026-11-30T04:01:00.000Z'));
    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.75,
      confidence: 0.8,
      reply: '又完成一些。',
      contributions: [{ attributeId: goal.attributes[0].id, amount: 0.8 }],
    });
    const secondFeedback = await submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId: originalAction.id, message: '我又练习了一次。', idempotencyKey: 'week-two-feedback' }),
    }));
    expect(secondFeedback.status).toBe(201);
    const contributionRows = runWithUser({ id: 'test-user', username: 'test-user' }, () => getGoalAttributeContributions(goal.id, goal.attributes[0].id)).filter(row => row.actionId === originalAction.id);
    expect(contributionRows).toHaveLength(2);
    expect(contributionRows[0].amount).toBeCloseTo(0.32);
    expect(contributionRows[1].amount).toBeCloseTo(0.16);
  });

  it('校验参数错误与前置条件缺失，并允许空意见', async () => {
    const invalidCreate = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-24' }),
    }));
    expect(invalidCreate.status).toBe(400);

    const noPlanCreate = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-23' }),
    }));
    expect(noPlanCreate.status).toBe(409);

    const missingRead = await readReview(new Request('http://localhost/api/v2/weekly-reviews/2026-11-23'), params('2026-11-23'));
    expect(missingRead.status).toBe(404);

    const missingFeedback = await submitReviewFeedback(
      new Request('http://localhost/api/v2/weekly-reviews/2026-11-23/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '下周继续' }),
      }),
      params('2026-11-23'),
    );
    expect(missingFeedback.status, JSON.stringify(await missingFeedback.clone().json())).toBe(404);

    await enableGoal();
    const created = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-23' }),
    }));
    expect(created.status, JSON.stringify(await created.clone().json())).toBe(201);

    const invalidFeedback = await submitReviewFeedback(
        new Request('http://localhost/api/v2/weekly-reviews/2026-11-23/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ weekFeedback: 123, nextWeekFeedback: '正常文本' }),
        }),
        params('2026-11-23'),
    );
    expect(invalidFeedback.status).toBe(400);

    const emptyFeedback = await submitReviewFeedback(
      new Request('http://localhost/api/v2/weekly-reviews/2026-11-23/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekFeedback: '   ', nextWeekFeedback: '' }),
      }),
      params('2026-11-23'),
    );
    expect(emptyFeedback.status).toBe(200);
    expect(await emptyFeedback.json()).toMatchObject({
      nextWeekStart: '2026-11-30',
      revision: 1,
      review: {
        weekFeedback: '无',
        nextWeekFeedback: '无',
        status: 'draft_generated',
      },
    });
  });

  it('安全迁移旧版 v2_weekly_reviews 表结构，兼容已有数据与空反馈总结阶段', async () => {
    const dbPath = process.env.BUILDYOURSELF_DB!;
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`CREATE TABLE v2_weekly_reviews (
      week_start TEXT PRIMARY KEY,
      summary TEXT NOT NULL,
      week_feedback TEXT NOT NULL,
      next_week_feedback TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      request_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    legacyDb.prepare(`INSERT INTO v2_weekly_reviews
      (week_start, summary, week_feedback, next_week_feedback, plan_id, revision, request_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('2026-11-16', '历史周总结', '历史本周意见', '历史下周意见', 'legacy-plan-id', 1, 'legacy-req', '2026-11-22T10:00:00.000Z');
    legacyDb.close();

    await enableGoal();
    const created = await createReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-23' }),
    }));
    expect(created.status, JSON.stringify(await created.clone().json())).toBe(201);
    expect(await created.json()).toMatchObject({
      weekStart: '2026-11-23',
      status: 'awaiting_feedback',
      canSubmitFeedback: true,
    });

    const migratedLegacy = await readReview(new Request('http://localhost/api/v2/weekly-reviews/2026-11-16'), params('2026-11-16'));
    expect(migratedLegacy.status).toBe(404);
    const migratedDb = new DatabaseSync(dbPath);
    expect(migratedDb.prepare("SELECT summary FROM v2_weekly_reviews WHERE week_start='2026-11-16'").get()).toEqual({ summary: '历史周总结' });
    migratedDb.close();
  });
});
