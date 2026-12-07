import { describe, expect, it, vi } from 'vitest';
import { MemoryV2Adapter } from '../app/v2/gateway';
import { WorkspaceSession, type SessionIndexStorage } from '../app/v2/session/workspace-session';

function createMemoryStorage(): SessionIndexStorage {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: key => {
      map.delete(key);
    },
  };
}

describe('WorkspaceSession v0.2 flows', () => {
  it('clears a saved goal draft from the gateway, local storage, and URL', async () => {
    const gateway = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-12-02' });
    const storage = createMemoryStorage();
    let search = '';
    const session = new WorkspaceSession(gateway, {
      storage,
      urlSync: { readSearch: () => search, writeSearch: next => { search = next; } },
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-12-02T03:00:00.000Z'),
    });
    await session.bootstrap();
    await session.submitGoalDraftInput('我想学英语');
    const draftId = session.getSnapshot().activeDraft!.draft.id;
    session.openGoalDraftDrawer(draftId);
    expect(search).toContain(`draftId=${draftId}`);

    await session.clearActiveGoalDraft();

    expect(session.getSnapshot().activeDraft).toBeNull();
    expect(session.getSnapshot().draftReply).toBeNull();
    expect(session.getSnapshot().pendingDraftMessage).toBeNull();
    expect(session.getSnapshot().navigation.overlay).toEqual({ kind: 'goal-draft', draftId: null });
    expect(search).not.toContain('draftId=');
    expect(storage.getItem('buildyourself.v2.activeDraftId')).toBeNull();
    await expect(gateway.getGoalDraft(draftId)).rejects.toMatchObject({ kind: 'not_found' });
    expect(session.getSnapshot().goals).toEqual([]);

    const reloaded = new WorkspaceSession(gateway, { storage, timeZone: 'Asia/Shanghai' });
    await reloaded.bootstrap(search);
    expect(reloaded.getSnapshot().activeDraft).toBeNull();
  });

  it('keeps the saved draft and shows an error when clearing fails', async () => {
    const gateway = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-12-02' });
    const storage = createMemoryStorage();
    const session = new WorkspaceSession(gateway, {
      storage,
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-12-02T03:00:00.000Z'),
    });
    await session.bootstrap();
    await session.submitGoalDraftInput('我想学英语');
    const draftId = session.getSnapshot().activeDraft!.draft.id;
    vi.spyOn(gateway, 'deleteGoalDraft').mockRejectedValueOnce(new Error('删除失败'));

    await session.clearActiveGoalDraft();

    expect(session.getSnapshot().activeDraft?.draft.id).toBe(draftId);
    expect(session.getSnapshot().draftError?.message).toBe('删除失败');
    expect(storage.getItem('buildyourself.v2.activeDraftId')).toBe(draftId);
    expect(session.getSnapshot().busy.draft).toBe(false);
  });

  it('completes end-to-end goal draft -> confirm -> weekly plan edit/confirm -> calendar sync', async () => {
    const gateway = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-12-02' });
    const storage = createMemoryStorage();
    let search = '';
    const session = new WorkspaceSession(gateway, {
      storage,
      urlSync: { readSearch: () => search, writeSearch: next => { search = next; } },
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-12-02T03:00:00.000Z'),
    });

    await session.bootstrap();
    expect(session.getSnapshot().goals).toEqual([]);

    session.openGoalDraftDrawer();
    await session.submitGoalDraftInput('我想学英语');
    expect(session.getSnapshot().activeDraft?.validation.ready).toBe(false);

    await session.submitGoalDraftInput('三个月内每天 30 分钟');
    expect(session.getSnapshot().activeDraft?.validation.ready).toBe(true);

    await session.confirmActiveGoalDraft();
    expect(session.getSnapshot().goals).toHaveLength(1);
    expect(session.getSnapshot().navigation.route).toEqual({ view: 'weekly-plan', weekStart: '2026-11-30' });

    await session.sendWeeklyPlanMessage('2026-11-30', '请挪到周三');
    expect(session.getSnapshot().weeklyPlans['2026-11-30'].draft?.actions[0].scheduledDate).toBe('2026-12-02');

    await session.confirmWeeklyPlan('2026-11-30');
    expect(session.getSnapshot().calendarMonths['2026-12'].dates).toContain('2026-12-02');
    expect(session.getSnapshot().calendarDays['2026-12-02'].actions).toHaveLength(1);
  });

  it('recovers automatically from 409 revision conflicts on goal draft and weekly plan', async () => {
    const gateway = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-11-30' });
    const session = new WorkspaceSession(gateway, {
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-11-30T03:00:00.000Z'),
    });
    await session.bootstrap();

    await session.submitGoalDraftInput('我想学英语，每天 30 分钟');
    const draftId = session.getSnapshot().activeDraft!.draft.id;
    gateway.bumpGoalDraftRevisionExternally(draftId, '工作场景英语');

    await session.confirmActiveGoalDraft();
    expect(session.getSnapshot().draftConflictNotice).toContain('已自动拉取最新版本');
    expect(session.getSnapshot().activeDraft?.draft.revision).toBe(2);
    expect(session.getSnapshot().activeDraft?.draft.title).toBe('工作场景英语');

    await session.confirmActiveGoalDraft();
    expect(session.getSnapshot().goals).toHaveLength(1);

    gateway.bumpWeeklyPlanRevisionExternally('2026-11-30');
    await session.confirmWeeklyPlan('2026-11-30');
    expect(session.getSnapshot().weeklyPlanError?.kind).toBe('conflict');
    expect(session.getSnapshot().weeklyPlans['2026-11-30'].draft?.revision).toBe(2);
  });

  it('handles partial confirm failure, retry, and generating auto-polling', async () => {
    const gateway = new MemoryV2Adapter({ currentWeekStart: '2026-11-30', today: '2026-11-30' });
    gateway.nextConfirmPlanStatus = 'failed';
    const session = new WorkspaceSession(gateway, {
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-11-30T03:00:00.000Z'),
      pollDelayMs: 5,
    });
    await session.bootstrap();

    await session.submitGoalDraftInput('提升体能，每周 3 次');
    await session.confirmActiveGoalDraft();

    const recovery = session.getSnapshot().goalConfirmRecovery;
    expect(recovery?.generation.status).toBe('failed');
    expect(session.getSnapshot().goals).toHaveLength(1);

    await session.retryGoalWeeklyPlan(recovery!.goalId, recovery!.weekStart);
    expect(session.getSnapshot().goalConfirmRecovery).toBeNull();
    expect(session.getSnapshot().weeklyPlans['2026-11-30'].draft).toBeTruthy();

    // Also test generating -> polling -> ready.
    gateway.nextConfirmPlanStatus = 'generating';
    gateway.pollsUntilReady = 1;
    await session.submitGoalDraftInput('完成测试工具，每天 45 分钟');
    await session.confirmActiveGoalDraft();
    expect(session.getSnapshot().goalConfirmRecovery?.generation.status).toBe('generating');

    await new Promise(resolve => setTimeout(resolve, 40));
    expect(session.getSnapshot().goalConfirmRecovery).toBeNull();
  });

  it('handles many-to-many shared action partial completion, misc separation, idempotency, and weekly carryover', async () => {
    const gateway = new MemoryV2Adapter({
      currentWeekStart: '2026-11-30',
      today: '2026-11-30',
      goals: [
        {
          id: 'goal-1',
          sourceDraftId: 'd1',
          sourceIntent: '学英语',
          title: '工作英语',
          description: '会议表达',
          constraints: { status: 'confirmed', items: [] },
          attributes: [{ id: 'attr-1', name: '口语', description: '流畅表达', progress: 0 }],
          state: 'enabled',
          createdAt: '2026-11-30T00:00:00.000Z',
        },
        {
          id: 'goal-2',
          sourceDraftId: 'd2',
          sourceIntent: '做项目',
          title: '性能工具',
          description: '英文文档汇报',
          constraints: { status: 'confirmed', items: [] },
          attributes: [{ id: 'attr-2', name: '英文展示', description: '演示项目', progress: 0 }],
          state: 'enabled',
          createdAt: '2026-11-30T00:00:00.000Z',
        },
      ],
      weeklyPlans: [
        {
          id: 'plan-1',
          weekStart: '2026-11-30',
          revision: 1,
          activeRevision: 1,
          status: 'confirmed',
          actions: [
            {
              actionId: 'shared-act',
              title: '准备英文性能测试汇报',
              description: '同时推进两个目标',
              scheduledDate: '2026-11-30',
              goalIds: ['goal-1', 'goal-2'],
              attributeIds: ['attr-1', 'attr-2'],
              goals: [
                { id: 'goal-1', title: '工作英语', attributes: [{ id: 'attr-1', name: '口语' }] },
                { id: 'goal-2', title: '性能工具', attributes: [{ id: 'attr-2', name: '英文展示' }] },
              ],
            },
          ],
          reply: '已确认',
          userMessage: null,
          createdAt: '2026-11-30T00:00:00.000Z',
        },
      ],
    });

    const storage = createMemoryStorage();
    let search = '';
    const session = new WorkspaceSession(gateway, {
      storage,
      urlSync: { readSearch: () => search, writeSearch: next => { search = next; } },
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-11-30T03:00:00.000Z'),
    });
    await session.bootstrap();

    // Shared action visible once on day view.
    expect(session.getSnapshot().calendarDays['2026-11-30'].actions).toHaveLength(1);

    // Partial completion contributes to both attributes.
    const partial = await session.submitActionFeedback({
      actionId: 'shared-act',
      message: '完成了一半提纲',
      performedOn: '2026-11-30',
    });
    expect(partial?.contributions).toHaveLength(2);
    expect(session.getSnapshot().goals.find(g => g.id === 'goal-1')?.attributes[0].progress).toBe(5);
    expect(session.getSnapshot().goals.find(g => g.id === 'goal-2')?.attributes[0].progress).toBe(5);

    // Misc feedback does not change attribute progress and is persisted in recentMiscIds.
    const misc = await session.submitActionFeedback({
      message: '去超市买菜',
      performedOn: '2026-11-30',
    });
    expect(misc?.kind).toBe('misc');
    expect(session.getSnapshot().recentMiscIds).toContain(misc!.id);
    expect(session.getSnapshot().goals.find(g => g.id === 'goal-1')?.attributes[0].progress).toBe(5);

    // Weekly review carries unfinished shared-act over to next week with same actionId.
    await session.navigate({ view: 'review', weekStart: '2026-11-30' });
    await session.createWeeklyReview('2026-11-30');
    await session.submitWeeklyReviewFeedback('2026-11-30', {
      weekFeedback: '完成了前一半',
      nextWeekFeedback: '下周继续收尾',
    });

    const nextBundle = session.getSnapshot().weeklyPlans['2026-12-07'];
    expect(nextBundle.draft?.actions[0].actionId).toBe('shared-act');
    await session.confirmWeeklyPlan('2026-12-07');

    // Completing next week only adds incremental contribution (+5 -> total 10, never double-counted).
    const complete = await session.submitActionFeedback({
      actionId: 'shared-act',
      message: '全部完成并演练完毕',
      performedOn: '2026-12-07',
    });
    expect(complete?.contributions.map(item => item.amount)).toEqual([5, 5]);
    expect(session.getSnapshot().goals.find(g => g.id === 'goal-1')?.attributes[0].progress).toBe(10);

    // Reload recovery restores stored draftId / misc records & URL route.
    await session.submitGoalDraftInput('新的阅读目标');
    const savedDraftId = session.getSnapshot().activeDraft!.draft.id;
    const reloaded = new WorkspaceSession(gateway, {
      storage,
      timeZone: 'Asia/Shanghai',
      now: () => new Date('2026-12-07T03:00:00.000Z'),
    });
    await reloaded.bootstrap(`?view=action&actionId=shared-act&draftId=${savedDraftId}`);
    expect(reloaded.getSnapshot().activeDraft?.draft.id).toBe(savedDraftId);
    expect(reloaded.getSnapshot().feedbackRecords[misc!.id]?.kind).toBe('misc');
    expect(reloaded.getSnapshot().actionDetails['shared-act']?.feedback).toHaveLength(2);
  });
});
