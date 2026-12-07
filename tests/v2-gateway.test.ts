import { describe, expect, it, vi } from 'vitest';
import { GatewayError, HttpV2Adapter, MemoryV2Adapter } from '../app/v2/gateway';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HttpV2Adapter', () => {
  it('normalizes redundant schema fields and passes timeZone on calendar endpoints', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });

      if (url.startsWith('/api/v2/weekly-plans/2026-11-30') && (init?.method ?? 'GET') === 'GET') {
        return jsonResponse({
          weekStart: '2026-11-30',
          plan: {
            id: 'plan-1',
            weekStart: '2026-11-30',
            revision: 1,
            activeRevision: 1,
            status: 'confirmed',
            actions: [
              {
                id: 'act-1',
                title: '录制英文项目介绍',
                description: '3 分钟介绍',
                date: '2026-12-02',
                goalIds: ['goal-1'],
                attributeIds: ['attr-1'],
                goals: [{ id: 'goal-1', title: '英语表达', attributes: [{ id: 'attr-1', name: '口语' }] }],
              },
            ],
            reply: '已确认',
            userMessage: null,
            createdAt: '2026-11-30T00:00:00.000Z',
          },
          draft: null,
          activePlan: null,
          activeRevision: 1,
          versions: [],
          generation: { status: 'ready', weekStart: '2026-11-30', error: null, planId: 'plan-1', updatedAt: null, goals: [] },
        });
      }

      if (url.startsWith('/api/v2/calendar/days/2026-12-02')) {
        return jsonResponse({
          date: '2026-12-02',
          timeZone: 'Asia/Shanghai',
          actions: [
            {
              actionId: 'act-1',
              title: '录制英文项目介绍',
              description: '3 分钟介绍',
              scheduledDate: '2026-12-02',
              performedOn: null,
              submittedAt: null,
              source: 'planned',
              goals: [{ id: 'goal-1', title: '英语表达', attributes: [{ id: 'attr-1', name: '口语' }] }],
              completionFraction: 0.5,
            },
          ],
        });
      }

      if (url === '/api/v2/actions/act-1') {
        return jsonResponse({
          id: 'act-1',
          title: '录制英文项目介绍',
          description: '3 分钟介绍',
          source: 'planned',
          scheduledDate: '2026-12-02',
          performedOn: '2026-12-02',
          submittedAt: '2026-12-02T10:00:00.000Z',
          goals: [],
          goalIds: ['goal-1'],
          attributeIds: ['attr-1'],
          completionFraction: 0.5,
          action: {
            id: 'act-1',
            actionId: 'act-1',
            title: '录制英文项目介绍',
            description: '3 分钟介绍',
            source: 'planned',
            scheduledDate: '2026-12-02',
            performedOn: '2026-12-02',
            submittedAt: '2026-12-02T10:00:00.000Z',
            goals: [],
            goalIds: ['goal-1'],
            attributeIds: ['attr-1'],
            weekStarts: ['2026-11-30'],
            completionFraction: 0.5,
          },
          feedback: [],
        });
      }

      return jsonResponse({
        id: 'fb-1',
        kind: 'misc',
        source: 'misc',
        actionId: null,
        message: '买菜',
        performedOn: '2026-12-02',
        submittedAt: '2026-12-02T11:00:00.000Z',
        assessment: { completion: 1, confidence: 0.9, reply: '已记入杂项。' },
        contributions: [],
        action: null,
        misc: { id: 'fb-1', title: '买菜', message: '买菜', performedOn: '2026-12-02', submittedAt: '2026-12-02T11:00:00.000Z' },
        feedback: {
          id: 'fb-1',
          kind: 'misc',
          source: 'misc',
          actionId: null,
          message: '买菜',
          performedOn: '2026-12-02',
          submittedAt: '2026-12-02T11:00:00.000Z',
          assessment: { completion: 1, confidence: 0.9, reply: '已记入杂项。' },
          contributions: [],
          action: null,
          misc: { id: 'fb-1', title: '买菜', message: '买菜', performedOn: '2026-12-02', submittedAt: '2026-12-02T11:00:00.000Z' },
        },
        idempotent: true,
      });
    });

    const adapter = new HttpV2Adapter({ fetchFn: fetchMock, getTimeZone: () => 'Asia/Shanghai' });

    const planBundle = await adapter.getWeeklyPlan('2026-11-30');
    expect(planBundle.plan?.actions[0]).toMatchObject({ actionId: 'act-1', scheduledDate: '2026-12-02' });

    const day = await adapter.getCalendarDay('2026-12-02');
    expect(calls[1].url).toBe('/api/v2/calendar/days/2026-12-02?timeZone=Asia%2FShanghai');
    expect(day.actions[0].completion).toBe(0.5);

    const detail = await adapter.getAction('act-1');
    expect(detail).toMatchObject({ actionId: 'act-1', completion: 0.5, weekStarts: ['2026-11-30'] });

    const fb = await adapter.submitActionFeedback({ message: '买菜', idempotencyKey: 'k1' });
    expect(fb).toMatchObject({ id: 'fb-1', kind: 'misc', idempotent: true });
  });

  it('maps HTTP 409, 422, 404, 503 and network errors into GatewayError', async () => {
    const adapterFor = (status: number, body: unknown) =>
      new HttpV2Adapter({ fetchFn: vi.fn(async () => jsonResponse(body, status)) });

    await expect(adapterFor(409, { error: '版本已过期' }).confirmGoalDraft('d1', 1))
      .rejects.toMatchObject({ name: 'GatewayError', kind: 'conflict', status: 409, message: '版本已过期' });

    await expect(adapterFor(422, { error: '校验失败', issues: ['请确认约束'] }).confirmGoalDraft('d1', 1))
      .rejects.toMatchObject({ kind: 'validation', status: 422, issues: ['请确认约束'] });

    await expect(adapterFor(404, { error: '不存在' }).getGoal('g1'))
      .rejects.toMatchObject({ kind: 'not_found', status: 404 });

    await expect(adapterFor(503, { error: 'Agent 不可用' }).createGoalDraft('学英语'))
      .rejects.toMatchObject({ kind: 'agent_unavailable', status: 503 });

    const networkAdapter = new HttpV2Adapter({
      fetchFn: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    });
    await expect(networkAdapter.listGoals()).rejects.toBeInstanceOf(GatewayError);
    await expect(networkAdapter.listGoals()).rejects.toMatchObject({ kind: 'network', status: null });
  });

  it('deletes a goal draft through the HTTP API', async () => {
    const fetchMock: typeof fetch = vi.fn(async () => jsonResponse({ id: 'draft/1' }));
    const adapter = new HttpV2Adapter({ fetchFn: fetchMock });

    await expect(adapter.deleteGoalDraft('draft/1')).resolves.toEqual({ id: 'draft/1' });
    expect(fetchMock).toHaveBeenCalledWith('/api/v2/goal-drafts/draft%2F1', expect.objectContaining({ method: 'DELETE' }));
  });
});

describe('MemoryV2Adapter', () => {
  it('deletes only unconfirmed drafts', async () => {
    const memory = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-11-30' });
    const first = await memory.createGoalDraft('我想学英语');
    const second = await memory.createGoalDraft('我想学摄影，每天 30 分钟');

    await expect(memory.deleteGoalDraft(first.draft.id)).resolves.toEqual({ id: first.draft.id });
    await expect(memory.getGoalDraft(first.draft.id)).rejects.toMatchObject({ kind: 'not_found', status: 404 });
    await expect(memory.deleteGoalDraft('missing')).rejects.toMatchObject({ kind: 'not_found', status: 404 });

    const confirmation = await memory.confirmGoalDraft(second.draft.id, second.draft.revision);
    await expect(memory.deleteGoalDraft(second.draft.id)).rejects.toMatchObject({ kind: 'conflict', status: 409 });
    expect(await memory.getGoal(confirmation.goalId)).toMatchObject({ sourceDraftId: second.draft.id });
  });

  it('enforces draft validation (422), revision conflict (409), and idempotency key semantics', async () => {
    const memory = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-11-30' });
    const created = await memory.createGoalDraft('我想学英语');
    expect(created.validation.ready).toBe(false);

    await expect(memory.confirmGoalDraft(created.draft.id, 1)).rejects.toMatchObject({ kind: 'validation' });
    await expect(memory.sendGoalDraftMessage(created.draft.id, '每天 30 分钟', 99)).rejects.toMatchObject({ kind: 'conflict' });

    const clarified = await memory.sendGoalDraftMessage(created.draft.id, '三个月内每天 30 分钟', 1);
    expect(clarified.validation.ready).toBe(true);
    expect(clarified.draft.revision).toBe(2);

    const firstMisc = await memory.submitActionFeedback({ message: '取快递', idempotencyKey: 'retry-1' });
    const replayMisc = await memory.submitActionFeedback({ message: '取快递', idempotencyKey: 'retry-1' });
    expect(replayMisc.id).toBe(firstMisc.id);
    expect(replayMisc.idempotent).toBe(true);

    await expect(memory.submitActionFeedback({ message: '买菜', idempotencyKey: 'retry-1' }))
      .rejects.toMatchObject({ kind: 'conflict' });
  });
});
