vi.mock('../lib/pi-config', async importOriginal => ({ ...await importOriginal<typeof import('../lib/pi-config')>(), requireService: () => {} }));
vi.mock('../lib/auth', async importOriginal => ({ ...await importOriginal<typeof import('../lib/auth')>(), requireApiUser: async () => ({ id: 'test-user', username: 'test-user' }) }));
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST as createGoalDraft } from '../app/api/v2/goal-drafts/route';
import { GET as getGoalDraft } from '../app/api/v2/goal-drafts/[id]/route';
import { POST as sendGoalDraftMessage } from '../app/api/v2/goal-drafts/[id]/messages/route';
import { POST as confirmGoalDraft } from '../app/api/v2/goal-drafts/[id]/confirm/route';
import { GET as listGoals } from '../app/api/v2/goals/route';
import { GET as getGoal } from '../app/api/v2/goals/[id]/route';
import { GET as getAttributeContributions } from '../app/api/v2/goals/[id]/attributes/[attributeId]/contributions/route';
import { GET as getWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/route';
import { POST as editWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/draft/messages/route';
import { POST as confirmWeeklyPlan } from '../app/api/v2/weekly-plans/[weekStart]/draft/confirm/route';
import { GET as getCalendarMonth } from '../app/api/v2/calendar/months/[month]/route';
import { GET as getCalendarDay } from '../app/api/v2/calendar/days/[date]/route';
import { POST as submitActionFeedback } from '../app/api/v2/action-feedback/route';
import { GET as getActionFeedback } from '../app/api/v2/action-feedback/[id]/route';
import { GET as getAction } from '../app/api/v2/actions/[id]/route';
import { POST as createWeeklyReview } from '../app/api/v2/weekly-reviews/route';
import { GET as getWeeklyReview } from '../app/api/v2/weekly-reviews/[weekStart]/route';
import { POST as submitWeeklyReviewFeedback } from '../app/api/v2/weekly-reviews/[weekStart]/feedback/route';

const {
  proposeGoalDraft,
  proposeWeeklyPlan,
  proposeWeeklyReviewSummary,
  proposeNextWeekPlanFromReview,
  proposeActionAssessment,
} = vi.hoisted(() => ({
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

const directory = mkdtempSync(join(tmpdir(), 'buildyourself-v2-acceptance-'));
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
const goalProposal = {
  title: '长期成长目标',
  description: '通过持续行动提升能力。',
  constraints: { status: 'confirmed', items: [] },
  attributes: [
    { name: '表达能力', description: '清楚表达观点' },
    { name: '持续练习', description: '保持练习节奏' },
  ],
  clarifyingQuestions: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-24T04:00:00.000Z'));
  process.env.BUILDYOURSELF_DB = join(directory, `${randomUUID()}.sqlite`);
  proposeGoalDraft.mockReset().mockResolvedValue({ reply: '目标已整理。', draft: goalProposal });
  proposeWeeklyPlan.mockReset().mockImplementation(async ({ goals, currentPlan, message }: {
    goals: Array<{ id: string; attributes: Array<{ id: string }> }>;
    currentPlan: { actions: Array<{ id: string; title: string; description: string; date: string }> } | null;
    message?: string;
  }) => ({
    reply: '已生成共享练习行动。',
    actions: [currentPlan ? {
      ...currentPlan.actions[0],
      operation: 'update' as const,
      date: message?.includes('周二') ? '2026-12-01' : message?.includes('周四') ? '2026-11-26' : currentPlan.actions[0].date,
      goalIds: goals.map(goal => goal.id),
      attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
    } : {
      operation: 'add' as const,
      title: '练习目标相关表达',
      description: '围绕目标持续练习。',
      date: '2026-11-25',
      goalIds: goals.map(goal => goal.id),
      attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
    }],
  }));
  proposeWeeklyReviewSummary.mockReset().mockResolvedValue({
    summary: '本周完成共享练习一半，另记录了一次计划外练习和一次杂项。',
  });
  proposeNextWeekPlanFromReview.mockReset().mockImplementation(async ({ currentActions }: {
    currentActions: Array<{ id: string; title: string; goalIds: string[]; attributeIds: string[] }>;
  }) => ({
    reply: '已根据本周总结与你的意见生成下周规划草稿。',
    actions: currentActions.map(action => ({ ...action, operation: 'update', date: '2026-11-30' })),
  }));
  proposeActionAssessment.mockReset().mockResolvedValue({ completion: 0.5, confidence: 0.8, reply: '完成了一部分。', contributions: [] });
});
afterEach(() => vi.useRealTimers());
afterAll(() => rmSync(directory, { recursive: true, force: true }));

async function enableGoal() {
  const draftResponse = await createGoalDraft(new Request('http://localhost/api/v2/goal-drafts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '我想持续提升自己' }),
  }));
  const { draft } = await draftResponse.json();
  return confirmGoalDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: draft.revision }),
  }), params({ id: draft.id }));
}

async function confirmPlan(plan: { weekStart: string; revision: number }) {
  return confirmWeeklyPlan(new Request(`http://localhost/api/v2/weekly-plans/${plan.weekStart}/draft/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: plan.revision }),
  }), params({ weekStart: plan.weekStart }));
}

describe('v0.2 全链路联调场景验收（HTTP，Agent 受控）', () => {
  it('联调场景 1：空白状态输入「我想学英语」，多轮澄清后确认目标、读取属性与首周草稿、调日期确认并按月和日查看', async () => {
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toEqual([]);
    expect((await (await getCalendarMonth(new Request('http://localhost/api/v2/calendar/months/2026-11'), params({ month: '2026-11' }))).json()).dates).toEqual([]);

    proposeGoalDraft
      .mockResolvedValueOnce({
        reply: '你希望通过什么具体结果来判断英语学成了？',
        draft: {
          title: '学习英语',
          description: '提升英语综合能力',
          constraints: { status: 'needs_clarification', items: [] },
          attributes: [{ name: '口语表达', description: '流畅介绍项目' }],
          clarifyingQuestions: ['你希望通过什么具体结果来判断英语学成了？'],
        },
      })
      .mockResolvedValueOnce({
        reply: '明白了。你每周可以投入多少时间练习？',
        draft: {
          title: '提升英语项目表达能力',
          description: '三个月内用英语独立做 10 分钟项目介绍。',
          constraints: { status: 'needs_clarification', items: ['三个月内达成'] },
          attributes: [
            { name: '口语表达', description: '英文项目介绍的流畅度' },
            { name: '听力理解', description: '听懂常见问题并作答' },
          ],
          clarifyingQuestions: ['每周能安排几天、每次多久练习？'],
        },
      })
      .mockResolvedValueOnce({
        reply: '目标信息已完整，可以核对并确认启用。',
        draft: {
          title: '提升英语项目表达能力',
          description: '三个月内用英语独立做 10 分钟项目介绍。',
          constraints: { status: 'confirmed', items: ['三个月内达成', '工作日每天练习 30 分钟'] },
          attributes: [
            { name: '口语表达', description: '英文项目介绍的流畅度' },
            { name: '听力理解', description: '听懂常见问题并作答' },
          ],
          clarifyingQuestions: [],
        },
      });

    const created = await createGoalDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    expect(created.status).toBe(201);
    const firstDraft = (await created.json()).draft;
    expect(firstDraft).toMatchObject({ revision: 1, constraints: { status: 'needs_clarification' } });
    expect(firstDraft.clarifyingQuestions).toHaveLength(1);
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toEqual([]);

    const turn1 = await sendGoalDraftMessage(
      new Request(`http://localhost/api/v2/goal-drafts/${firstDraft.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: firstDraft.revision, message: '三个月内能用英语做 10 分钟项目介绍。' }),
      }),
      params({ id: firstDraft.id }),
    );
    expect(turn1.status).toBe(200);
    const secondDraft = (await turn1.json()).draft;
    expect(secondDraft.revision).toBe(2);
    expect(secondDraft.clarifyingQuestions).toHaveLength(1);

    const turn2 = await sendGoalDraftMessage(
      new Request(`http://localhost/api/v2/goal-drafts/${firstDraft.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: secondDraft.revision, message: '工作日每天练习 30 分钟。' }),
      }),
      params({ id: firstDraft.id }),
    );
    expect(turn2.status).toBe(200);
    const readyDraft = (await turn2.json()).draft;
    expect(readyDraft).toMatchObject({
      revision: 3,
      constraints: { status: 'confirmed' },
      clarifyingQuestions: [],
    });

    const reopenedDraft = await getGoalDraft(new Request('http://localhost'), params({ id: firstDraft.id }));
    expect((await reopenedDraft.json()).draft.revision).toBe(3);

    const confirmedGoal = await confirmGoalDraft(
      new Request(`http://localhost/api/v2/goal-drafts/${firstDraft.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: readyDraft.revision }),
      }),
      params({ id: firstDraft.id }),
    );
    expect(confirmedGoal.status).toBe(201);
    const { goalId, weekStart, weeklyPlanGeneration } = await confirmedGoal.json();
    expect(weekStart).toBe('2026-11-23');
    expect(weeklyPlanGeneration.status).toBe('ready');

    const goalDetail = await (await getGoal(new Request('http://localhost'), params({ id: goalId }))).json();
    expect(goalDetail.goal).toMatchObject({
      id: goalId,
      title: '提升英语项目表达能力',
      state: 'enabled',
      attributes: [
        { name: '口语表达', progress: 0 },
        { name: '听力理解', progress: 0 },
      ],
    });

    const weekReadResponse = await getWeeklyPlan(new Request('http://localhost'), params({ weekStart }));
    expect(weekReadResponse.status).toBe(200);
    const weekRead = await weekReadResponse.json();
    expect(weekRead.activePlan).toBeNull();
    expect(weekRead.draft.revision).toBe(1);
    expect(weekRead.draft.actions[0].scheduledDate).toBe('2026-11-25');

    const editedWeek = await editWeeklyPlan(
      new Request(`http://localhost/api/v2/weekly-plans/${weekStart}/draft/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: weekRead.draft.revision, message: '把这项练习改到周四。' }),
      }),
      params({ weekStart }),
    );
    expect(editedWeek.status).toBe(200);
    const editedDraft = (await editedWeek.json()).draft;
    expect(editedDraft.revision).toBe(2);
    expect(editedDraft.actions[0].scheduledDate).toBe('2026-11-26');

    const confirmedWeek = await confirmPlan({ weekStart, revision: editedDraft.revision });
    expect(confirmedWeek.status).toBe(200);

    const month = await (await getCalendarMonth(new Request('http://localhost/api/v2/calendar/months/2026-11'), params({ month: '2026-11' }))).json();
    expect(month.dates).toEqual(['2026-11-26']);

    const emptyOldDay = await (await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-25'), params({ date: '2026-11-25' }))).json();
    expect(emptyOldDay.actions).toEqual([]);

    const thursday = await (await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-26'), params({ date: '2026-11-26' }))).json();
    expect(thursday.actions).toMatchObject([{
      actionId: editedDraft.actions[0].id,
      scheduledDate: '2026-11-26',
      source: 'planned',
      completionFraction: null,
      goals: [{ id: goalId, title: '提升英语项目表达能力' }],
    }]);
  });

  it('联调场景 2、3、4：共享行动部分完成评估、计划外有收益与杂项及重试幂等、两步式周复盘及跨周增量重读', async () => {
    const firstEnabledResponse = await enableGoal();
    const firstEnabled = await firstEnabledResponse.json();
    expect(firstEnabledResponse.status).toBe(201);
    const firstGoal = firstEnabled.goal;
    const firstPlan = firstEnabled.weeklyPlanGeneration.plan;
    expect((await confirmPlan(firstPlan)).status).toBe(200);

    const secondEnabledResponse = await enableGoal();
    const secondEnabled = await secondEnabledResponse.json();
    expect(secondEnabledResponse.status).toBe(201);
    const secondGoal = secondEnabled.goal;
    const sharedPlan = secondEnabled.weeklyPlanGeneration.plan;
    expect(sharedPlan.actions).toHaveLength(1);
    expect(sharedPlan.actions[0].goalIds).toEqual(expect.arrayContaining([firstGoal.id, secondGoal.id]));
    expect(sharedPlan.actions[0].attributeIds).toEqual(expect.arrayContaining([
      ...firstGoal.attributes.map((item: { id: string }) => item.id),
      ...secondGoal.attributes.map((item: { id: string }) => item.id),
    ]));
    expect((await confirmPlan(sharedPlan)).status).toBe(200);
    const action = sharedPlan.actions[0];

    // Scenario 2: Shared action partial completion feedback + daily single-item view + attribute traceability
    const month = await getCalendarMonth(new Request('http://localhost/api/v2/calendar/months/2026-11?timeZone=Asia%2FShanghai'), params({ month: '2026-11' }));
    expect((await month.json()).dates).toEqual(['2026-11-25']);
    const scheduledDay = await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-25?timeZone=Asia%2FShanghai'), params({ date: '2026-11-25' }));
    const calendarActions = (await scheduledDay.json()).actions;
    expect(calendarActions).toHaveLength(1);
    expect(calendarActions[0].actionId).toBe(action.id);
    expect(calendarActions[0].goals.map((goal: { id: string }) => goal.id).sort()).toEqual([firstGoal.id, secondGoal.id].sort());

    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.5,
      confidence: 0.8,
      reply: '完成了一部分。',
      contributions: [
        ...firstGoal.attributes.map((attribute: { id: string }) => ({ attributeId: attribute.id, amount: 0.5 })),
        ...secondGoal.attributes.map((attribute: { id: string }) => ({ attributeId: attribute.id, amount: 0.4 })),
      ],
    });
    const feedbackBody = { actionId: action.id, message: '共享练习完成一半。', performedOn: '2026-11-25', idempotencyKey: 'closure-planned-1' };
    const submitPlanned = () => submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(feedbackBody),
    }));
    const feedbackResponse = await submitPlanned();
    const feedback = await feedbackResponse.json();
    expect(feedbackResponse.status).toBe(201);
    expect(feedback.kind).toBe('planned_action');
    expect(feedback.source).toBe('planned');
    expect(feedback.feedback.assessment).toMatchObject({ completion: 0.5, confidence: 0.8 });
    expect(feedback.feedback.contributions).toHaveLength(4);
    const retryResponse = await submitPlanned();
    expect(retryResponse.status).toBe(200);
    expect((await retryResponse.json()).feedback.id).toBe(feedback.feedback.id);
    expect(proposeActionAssessment).toHaveBeenCalledTimes(1);

    for (const [goal, expectedAmount] of [[firstGoal, 0.2], [secondGoal, 0.16]] as const) {
      for (const attribute of goal.attributes) {
        const trace = await (await getAttributeContributions(
          new Request('http://localhost'),
          params({ id: goal.id, attributeId: attribute.id }),
        )).json();
        expect(trace.contributions).toHaveLength(1);
        expect(trace.contributions[0]).toMatchObject({ actionId: action.id, feedbackId: feedback.id });
        expect(trace.contributions[0].amount).toBeCloseTo(expectedAmount, 10);
      }
    }

    expect((await (await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-25'), params({ date: '2026-11-25' }))).json()).actions[0]).toMatchObject({
      completionFraction: 0.5,
      scheduledDate: '2026-11-25',
      performedOn: '2026-11-25',
    });

    const actionRead = await getAction(new Request('http://localhost'), params({ id: action.id }));
    expect(await actionRead.json()).toMatchObject({
      actionId: action.id,
      source: 'planned',
      scheduledDate: '2026-11-25',
      performedOn: '2026-11-25',
      completionFraction: 0.5,
    });

    // Scenario 3: Unplanned beneficial action & misc + retry idempotency
    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.5,
      confidence: 0.8,
      reply: '额外练习有收益。',
      contributions: [{ attributeId: firstGoal.attributes[0].id, amount: 0.4 }],
    });
    const submitUnplanned = () => submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '周末额外练习表达。', performedOn: '2026-11-28', idempotencyKey: 'closure-unplanned-1' }),
    }));
    const unplannedResponse = await submitUnplanned();
    const unplanned = await unplannedResponse.json();
    expect(unplanned.kind).toBe('unplanned_action');
    expect(unplanned.source).toBe('unplanned');
    expect(unplanned.feedback.performedOn).toBe('2026-11-28');
    const unplannedRetry = await submitUnplanned();
    expect(unplannedRetry.status).toBe(200);
    expect((await unplannedRetry.json()).feedback.id).toBe(unplanned.feedback.id);
    expect(proposeActionAssessment).toHaveBeenCalledTimes(2);

    const actualDay = await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-28'), params({ date: '2026-11-28' }));
    expect((await actualDay.json()).actions).toMatchObject([{
      actionId: unplanned.feedback.actionId,
      source: 'unplanned',
      scheduledDate: null,
      performedOn: '2026-11-28',
    }]);
    const monthAfterUnplanned = await getCalendarMonth(new Request('http://localhost/api/v2/calendar/months/2026-11'), params({ month: '2026-11' }));
    expect((await monthAfterUnplanned.json()).dates).toContain('2026-11-28');
    const unplannedContributionTrace = await getAttributeContributions(new Request('http://localhost'), params({ id: firstGoal.id, attributeId: firstGoal.attributes[0].id }));
    expect((await unplannedContributionTrace.json()).contributions).toContainEqual(expect.objectContaining({ actionId: unplanned.feedback.actionId }));

    proposeActionAssessment.mockResolvedValueOnce({ completion: 1, confidence: 1, reply: '记录为杂项。', contributions: [] });
    const submitMisc = () => submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '整理了桌面。', performedOn: '2026-11-28', idempotencyKey: 'closure-misc-1' }),
    }));
    const miscellaneous = await submitMisc();
    const miscellaneousResult = await miscellaneous.json();
    expect(miscellaneousResult.kind).toBe('misc');
    expect(miscellaneousResult.source).toBe('misc');
    expect(miscellaneousResult.actionId).toBeNull();
    expect(miscellaneousResult.feedback.contributions).toEqual([]);
    const miscRetry = await submitMisc();
    expect(miscRetry.status).toBe(200);
    expect((await miscRetry.json()).feedback.id).toBe(miscellaneousResult.id);
    expect(proposeActionAssessment).toHaveBeenCalledTimes(3);

    const reopenedMisc = await getActionFeedback(new Request('http://localhost'), params({ id: miscellaneousResult.id }));
    expect(await reopenedMisc.json()).toMatchObject({
      id: miscellaneousResult.id,
      kind: 'misc',
      source: 'misc',
      misc: { message: '整理了桌面。', performedOn: '2026-11-28' },
    });
    const goalAfterMiscRead = await getGoal(new Request('http://localhost'), params({ id: firstGoal.id }));
    const progressAfterMisc = (await goalAfterMiscRead.json()).goal.attributes.map((item: { progress: number }) => item.progress);
    expect(progressAfterMisc[0]).toBeCloseTo(0.36, 10);
    expect(progressAfterMisc[1]).toBeCloseTo(0.2, 10);
    const dayWithUnplanned = await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-11-28'), params({ date: '2026-11-28' }));
    expect((await dayWithUnplanned.json()).actions).toHaveLength(1);

    // Scenario 4: Two-step weekly review -> /feedback -> edit & confirm via /weekly-plans/{nextWeekStart}/draft/* -> incremental follow-up -> full re-read
    const summaryResponse = await createWeeklyReview(new Request('http://localhost/api/v2/weekly-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekStart: '2026-11-23' }),
    }));
    expect(summaryResponse.status).toBe(201);
    const summaryResult = await summaryResponse.json();
    expect(summaryResult).toMatchObject({
      weekStart: '2026-11-23',
      status: 'awaiting_feedback',
      canSubmitFeedback: true,
      nextWeekStart: '2026-11-30',
      summary: expect.any(String),
    });
    expect(proposeWeeklyReviewSummary.mock.calls.at(-1)?.[0].unplannedItems.map((item: { kind: string }) => item.kind).sort()).toEqual(['action', 'misc']);
    expect((await (await getWeeklyPlan(new Request('http://localhost'), params({ weekStart: '2026-11-30' }))).json()).draft).toBeNull();

    const feedbackReviewResponse = await submitWeeklyReviewFeedback(
      new Request('http://localhost/api/v2/weekly-reviews/2026-11-23/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekFeedback: '共享计划有帮助。', nextWeekFeedback: '下周保持节奏。' }),
      }),
      params({ weekStart: '2026-11-23' }),
    );
    expect(feedbackReviewResponse.status).toBe(200);
    const feedbackReviewResult = await feedbackReviewResponse.json();
    expect(feedbackReviewResult.nextWeekStart).toBe('2026-11-30');
    expect(feedbackReviewResult.revision).toBe(1);
    const nextPlan = feedbackReviewResult.nextWeekPlan.plan;
    expect(nextPlan.actions[0].id).toBe(action.id);
    expect(feedbackReviewResult.nextWeekPlan.activePlan).toBeNull();

    const editNextWeekResponse = await editWeeklyPlan(
      new Request('http://localhost/api/v2/weekly-plans/2026-11-30/draft/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: nextPlan.revision, message: '把练习放在周二。' }),
      }),
      params({ weekStart: '2026-11-30' }),
    );
    expect(editNextWeekResponse.status).toBe(200);
    const editedNextWeek = await editNextWeekResponse.json();
    expect(editedNextWeek.plan.actions[0]).toMatchObject({ id: action.id, date: '2026-12-01' });

    const confirmedNextWeek = await confirmPlan({ weekStart: '2026-11-30', revision: editedNextWeek.plan.revision });
    expect(confirmedNextWeek.status).toBe(200);

    vi.setSystemTime(new Date('2026-12-01T04:00:00.000Z'));
    proposeActionAssessment.mockResolvedValueOnce({
      completion: 0.75,
      confidence: 0.8,
      reply: '继续完成了一部分。',
      contributions: [
        ...firstGoal.attributes.map((attribute: { id: string }) => ({ attributeId: attribute.id, amount: 0.5 })),
        ...secondGoal.attributes.map((attribute: { id: string }) => ({ attributeId: attribute.id, amount: 0.4 })),
      ],
    });
    const continued = await submitActionFeedback(new Request('http://localhost/api/v2/action-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId: action.id, message: '下周继续练习。', idempotencyKey: 'closure-planned-2' }),
    }));
    expect(continued.status).toBe(201);

    // Discard all client-side state and re-read everything from fresh HTTP queries only.
    const freshGoals = (await (await listGoals(new Request('http://localhost'))).json()).goals as Array<{ id: string }>;
    expect(freshGoals).toHaveLength(2);
    const freshOldPlan = await (await getWeeklyPlan(new Request('http://localhost'), params({ weekStart: '2026-11-23' }))).json();
    expect(freshOldPlan.activePlan).toMatchObject({
      status: 'confirmed',
      actions: [{ id: action.id, date: '2026-11-25' }],
    });
    const freshNextPlan = await (await getWeeklyPlan(new Request('http://localhost'), params({ weekStart: '2026-11-30' }))).json();
    expect(freshNextPlan.activePlan).toMatchObject({
      status: 'confirmed',
      actions: [{ id: action.id, date: '2026-12-01' }],
    });
    const freshReview = await (await getWeeklyReview(new Request('http://localhost/api/v2/weekly-reviews/2026-11-23'), params({ weekStart: '2026-11-23' }))).json();
    expect(freshReview).toMatchObject({
      weekStart: '2026-11-23',
      status: 'draft_generated',
      summary: summaryResult.summary,
      weekFeedback: '共享计划有帮助。',
      nextWeekFeedback: '下周保持节奏。',
      nextWeekStart: '2026-11-30',
      nextWeekPlan: { activeRevision: 2, plan: { status: 'confirmed' } },
    });

    const decDay = await (await getCalendarDay(new Request('http://localhost/api/v2/calendar/days/2026-12-01'), params({ date: '2026-12-01' }))).json();
    expect(decDay.actions).toMatchObject([{
      actionId: action.id,
      scheduledDate: '2026-12-01',
      completionFraction: 0.75,
    }]);

    const freshActionDetail = await (await getAction(new Request('http://localhost'), params({ id: action.id }))).json();
    expect(freshActionDetail).toMatchObject({
      actionId: action.id,
      completionFraction: 0.75,
      weekStarts: ['2026-11-30', '2026-11-23'],
    });
    expect(freshActionDetail.feedback).toHaveLength(2);

    for (const [goal, expectedFirst, expectedAdditional] of [
      [firstGoal, 0.2, 0.1],
      [secondGoal, 0.16, 0.08],
    ] as const) {
      const freshGoalDetail = await (await getGoal(new Request('http://localhost'), params({ id: goal.id }))).json();
      for (const attribute of freshGoalDetail.goal.attributes as Array<{ id: string }>) {
        const trace = await (await getAttributeContributions(
          new Request('http://localhost'),
          params({ id: goal.id, attributeId: attribute.id }),
        )).json();
        const rows = trace.contributions.filter((row: { actionId: string }) => row.actionId === action.id);
        expect(rows).toHaveLength(2);
        expect(rows[0].amount).toBeCloseTo(expectedFirst, 10);
        expect(rows[1].amount).toBeCloseTo(expectedAdditional, 10);
      }
    }

    const freshMisc = await (await getActionFeedback(new Request('http://localhost'), params({ id: miscellaneousResult.id }))).json();
    expect(freshMisc).toMatchObject({ kind: 'misc', misc: { message: '整理了桌面。', performedOn: '2026-11-28' } });
  });
});
