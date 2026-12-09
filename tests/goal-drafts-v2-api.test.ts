vi.mock('../lib/pi-config', async importOriginal => ({ ...await importOriginal<typeof import('../lib/pi-config')>(), requireService: () => {} }));
vi.mock('../lib/auth', async importOriginal => ({ ...await importOriginal<typeof import('../lib/auth')>(), requireApiUser: async () => ({ id: 'test-user', username: 'test-user' }) }));
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST as createDraft } from '../app/api/v2/goal-drafts/route';
import { DELETE as deleteDraft, GET as getDraft } from '../app/api/v2/goal-drafts/[id]/route';
import { POST as sendMessage } from '../app/api/v2/goal-drafts/[id]/messages/route';
import { POST as confirmDraft } from '../app/api/v2/goal-drafts/[id]/confirm/route';
import { GET as listGoals } from '../app/api/v2/goals/route';
import { GET as getGoal } from '../app/api/v2/goals/[id]/route';

const { proposeGoalDraft, proposeWeeklyPlan } = vi.hoisted(() => ({ proposeGoalDraft: vi.fn(), proposeWeeklyPlan: vi.fn() }));
vi.mock('../lib/goal-draft-agent', () => ({ proposeGoalDraft }));
vi.mock('../lib/weekly-plan-agent', () => ({ proposeWeeklyPlan }));

const directory = mkdtempSync(join(tmpdir(), 'buildyourself-v2-goal-drafts-'));
beforeEach(() => {
  process.env.BUILDYOURSELF_DB = join(directory, `${randomUUID()}.sqlite`);
  proposeWeeklyPlan.mockReset();
  proposeGoalDraft.mockImplementation(async ({ message }: { message: string }) => message === '我想学英语'
    ? { reply: '你希望通过什么可观察的结果判断目标达成？', draft: { clarifyingQuestions: ['你希望通过什么可观察的结果判断目标达成？'] } }
    : { reply: '我整理了目标草稿，请核对名称、约束和属性。', draft: readyProposal });
  proposeWeeklyPlan.mockImplementation(async ({ weekStart, goals }: {
    weekStart: string; goals: Array<{ id: string; attributes: Array<{ id: string }> }>;
  }) => ({ reply: '已生成首周规划。', actions: [{
    operation: 'add' as const,
    title: '准备英文介绍', description: '练习英文项目介绍。', date: weekStart,
    goalIds: goals.map(goal => goal.id), attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
  }] }));
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const readyProposal = {
  title: '提升英语表达能力',
  description: '能够独立完成 10 分钟英文项目介绍并回答常见问题。',
  constraints: { status: 'confirmed', items: ['工作日每天可投入 30 分钟'] },
  attributes: [
    { name: '口语表达', description: '英文介绍的流畅度与清晰度' },
    { name: '听力理解', description: '听懂并回应常见问题' },
  ],
  clarifyingQuestions: [],
};

describe('v0.2 目标草稿 HTTP API', () => {
  it('清除未启用草稿后不能再读取或恢复', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft } = await created.json();

    const response = await deleteDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}`, {
      method: 'DELETE',
    }), params(draft.id));

    expect(response.status).toBe(204);
    expect((await getDraft(new Request('http://localhost'), params(draft.id))).status).toBe(404);
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toEqual([]);

    const replacement = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学摄影' }),
    }));
    expect(replacement.status).toBe(201);
    expect((await replacement.json()).draft.id).not.toBe(draft.id);
  });

  it('清除不存在的草稿返回 404', async () => {
    const response = await deleteDraft(new Request('http://localhost/api/v2/goal-drafts/missing', {
      method: 'DELETE',
    }), params('missing'));

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('找不到目标草稿');
  });

  it('已启用目标对应的草稿不能清除，已启用目标保持可读', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语，每天 30 分钟' }),
    }));
    const { draft } = await created.json();
    const confirmed = await confirmDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: draft.revision }),
    }), params(draft.id));
    const { goal } = await confirmed.json();

    const response = await deleteDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}`, {
      method: 'DELETE',
    }), params(draft.id));

    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe('已启用的目标草稿不能清除');
    expect((await getDraft(new Request('http://localhost'), params(draft.id))).status).toBe(200);
    expect((await getGoal(new Request('http://localhost'), params(goal.id))).status).toBe(200);
  });

  it('保存初始意图并可重新打开，草稿尚不进入已启用目标列表', async () => {
    const response = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语', agentDraft: { title: '不可信的浏览器提议' } }),
    }));
    const { draft } = await response.json();

    expect(response.status).toBe(201);
    expect(draft).toMatchObject({
      revision: 1, sourceIntent: '我想学英语', state: 'draft',
      constraints: { status: 'needs_clarification' },
    });
    expect(draft.clarifyingQuestions.length).toBeGreaterThan(0);
    expect(draft.title).toBe('');
    expect(proposeGoalDraft.mock.calls[0][0].currentDraft).toBeNull();
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toEqual([]);
    expect((await (await getDraft(new Request('http://localhost'), params(draft.id))).json()).draft).toEqual(draft);
  });

  it('跨请求保存自然语言回答和 Agent 提议，确认后目标及初始属性进度可读取', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft: first } = await created.json();
    const response = await sendMessage(new Request(`http://localhost/api/v2/goal-drafts/${first.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '希望三个月后能做英文项目介绍，工作日每天练习半小时。', revision: first.revision }),
    }), params(first.id));
    const { draft: updated } = await response.json();

    expect(response.status).toBe(200);
    expect(updated.revision).toBe(2);
    expect(updated.transcript).toHaveLength(4);
    expect(updated.transcript.map((entry: { role: string }) => entry.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(updated.title).toBe(readyProposal.title);
    expect(proposeGoalDraft.mock.calls.at(-1)?.[0].currentDraft.revision).toBe(first.revision);
    expect(updated.title).toBe(readyProposal.title);
    expect(updated.clarifyingQuestions).toEqual([]);

    const confirmed = await confirmDraft(new Request(`http://localhost/api/v2/goal-drafts/${first.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: updated.revision }),
    }), params(first.id));
    const { goalId, weekStart, goal, weeklyPlanGeneration } = await confirmed.json();
    const goals = await (await listGoals(new Request('http://localhost'))).json();
    const detail = await (await getGoal(new Request('http://localhost'), params(goal.id))).json();

    expect(confirmed.status).toBe(201);
    expect(goalId).toBe(goal.id);
    expect(weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(weeklyPlanGeneration.status, JSON.stringify(weeklyPlanGeneration)).toBe('ready');
    expect(weeklyPlanGeneration.weekStart).toBe(weekStart);
    expect(weeklyPlanGeneration.plan.actions).toHaveLength(1);
    expect(goals.goals).toHaveLength(1);
    expect(detail.goal).toMatchObject({
      id: goal.id, title: readyProposal.title, state: 'enabled',
      attributes: [
        { name: '口语表达', progress: 0 },
        { name: '听力理解', progress: 0 },
      ],
    });
  });

  it('拒绝过期版本并以 409 要求刷新', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft } = await created.json();
    await sendMessage(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '希望能做英文项目介绍。', revision: draft.revision }),
    }), params(draft.id));

    const response = await confirmDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: draft.revision }),
    }), params(draft.id));

    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain('刷新');
  });

  it('同一版本重复确认复用已启用目标', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft } = await created.json();
    const updated = await sendMessage(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我希望完成英文项目介绍。', revision: draft.revision }),
    }), params(draft.id));
    const ready = (await updated.json()).draft;
    const request = () => new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: ready.revision }),
    });

    const first = await confirmDraft(request(), params(draft.id));
    const second = await confirmDraft(request(), params(draft.id));
    const firstBody = await first.json();
    const secondBody = await second.json();

    expect(first.status, JSON.stringify(firstBody)).toBe(201);
    expect(second.status).toBe(200);
    expect(firstBody.goalId).toBe(firstBody.goal.id);
    expect(secondBody.goalId).toBe(firstBody.goal.id);
    expect(firstBody.weekStart).toBe(secondBody.weekStart);
    expect(proposeWeeklyPlan).toHaveBeenCalledOnce();
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toHaveLength(1);
  });

  it('首周规划生成失败后，重提交同一版本确认沿用已启用目标并重试生成', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft } = await created.json();
    const updated = await sendMessage(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我希望完成英文项目介绍。', revision: draft.revision }),
    }), params(draft.id));
    const ready = (await updated.json()).draft;

    proposeWeeklyPlan.mockRejectedValueOnce(new Error('首周规划服务暂时不可用'));
    const request = () => new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: ready.revision }),
    });

    const first = await confirmDraft(request(), params(draft.id));
    const firstBody = await first.json();
    expect(first.status, JSON.stringify(firstBody)).toBe(201);
    expect(firstBody.goalId).toBe(firstBody.goal.id);
    expect(firstBody.weeklyPlanGeneration).toMatchObject({
      status: 'failed',
      goalId: firstBody.goal.id,
      weekStart: firstBody.weekStart,
      attempts: 1,
    });
    expect(firstBody.weeklyPlanGeneration.plan).toBeUndefined();

    const retried = await confirmDraft(request(), params(draft.id));
    const retriedBody = await retried.json();
    expect(retried.status).toBe(200);
    expect(retriedBody.goalId).toBe(firstBody.goalId);
    expect(retriedBody.weekStart).toBe(firstBody.weekStart);
    expect(retriedBody.weeklyPlanGeneration).toMatchObject({
      status: 'ready',
      goalId: firstBody.goalId,
      weekStart: firstBody.weekStart,
      attempts: 2,
    });
    expect(retriedBody.weeklyPlanGeneration.plan.actions).toHaveLength(1);
    expect(proposeWeeklyPlan).toHaveBeenCalledTimes(2);
    expect((await (await listGoals(new Request('http://localhost'))).json()).goals).toHaveLength(1);
  });

  it('不完整草稿不能确认', async () => {
    const created = await createDraft(new Request('http://localhost/api/v2/goal-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '我想学英语' }),
    }));
    const { draft } = await created.json();
    const response = await confirmDraft(new Request(`http://localhost/api/v2/goal-drafts/${draft.id}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: draft.revision }),
    }), params(draft.id));

    expect(response.status).toBe(422);
    expect((await response.json()).issues.length).toBeGreaterThan(0);
  });
});
