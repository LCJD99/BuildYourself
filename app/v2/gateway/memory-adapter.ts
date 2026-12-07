import { GatewayError } from './errors';
import type {
  ActionDetail,
  ActionFeedback,
  ActionGoalSummary,
  AttributeContributionDelta,
  AttributeContributionRecord,
  CalendarAction,
  CalendarDay,
  CalendarMonth,
  Goal,
  GoalConfirmationResult,
  GoalDraft,
  GoalDraftResult,
  GoalDraftSnapshot,
  GoalDraftValidation,
  GoalWeeklyPlanRetryResult,
  GoalWeeklyPlansBundle,
  SubmitActionFeedbackInput,
  V2Gateway,
  WeeklyPlan,
  WeeklyPlanAction,
  WeeklyPlanBundle,
  WeeklyPlanDraftMessageResult,
  WeeklyPlanGeneration,
  WeeklyReview,
  WeeklyReviewFeedbackInput,
  WeeklyReviewSnapshot,
} from './types';

type StoredAction = {
  actionId: string;
  title: string;
  description: string;
  source: 'planned' | 'unplanned';
  scheduledDate: string | null;
  performedOn: string | null;
  submittedAt: string | null;
  goals: ActionGoalSummary[];
  goalIds: string[];
  attributeIds: string[];
  weekStarts: string[];
  completion: number | null;
};

type IdempotencyEntry = {
  fingerprint: string;
  feedback: ActionFeedback;
};

export type MemoryV2Seed = {
  currentWeekStart?: string;
  today?: string;
  timeZone?: string;
  goals?: Goal[];
  weeklyPlans?: WeeklyPlan[];
  actions?: StoredAction[];
};

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

function defaultWeekStart(): string {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}

/**
 * In-memory v0.2 backend adapter for Vitest tests.
 * Enforces revision conflicts (409), validation errors (422), idempotency keys,
 * cross-week actionId continuity, and partial confirmation failures.
 */
export class MemoryV2Adapter implements V2Gateway {
  private seq = 0;
  private readonly currentWeekStart: string;
  private readonly today: string;
  private readonly timeZone: string;

  private readonly drafts = new Map<string, GoalDraft>();
  private readonly goals = new Map<string, Goal>();
  private readonly weeklyPlans = new Map<string, WeeklyPlan[]>();
  private readonly goalGenerations = new Map<string, WeeklyPlanGeneration>();
  private readonly actions = new Map<string, StoredAction>();
  private readonly feedbacks = new Map<string, ActionFeedback>();
  private readonly actionFeedbackIds = new Map<string, string[]>();
  private readonly contributions = new Map<string, AttributeContributionRecord[]>();
  private readonly actionAttrTotals = new Map<string, number>();
  private readonly idempotencyCache = new Map<string, IdempotencyEntry>();
  private readonly reviews = new Map<string, WeeklyReview>();

  /** Optional test hooks to simulate partial confirm failures or async generation polling. */
  public nextConfirmPlanStatus: 'ready' | 'failed' | 'generating' = 'ready';
  public pollsUntilReady = 0;

  constructor(seed: MemoryV2Seed = {}) {
    this.currentWeekStart = seed.currentWeekStart ?? defaultWeekStart();
    this.today = seed.today ?? this.currentWeekStart;
    this.timeZone = seed.timeZone ?? 'Asia/Shanghai';

    for (const goal of seed.goals ?? []) {
      this.goals.set(goal.id, structuredClone(goal));
    }
    for (const plan of seed.weeklyPlans ?? []) {
      const list = this.weeklyPlans.get(plan.weekStart) ?? [];
      list.push(structuredClone(plan));
      this.weeklyPlans.set(plan.weekStart, list);
      if (plan.status === 'confirmed') {
        for (const action of plan.actions) {
          this.ensurePlannedActionRecord(action, plan.weekStart);
        }
      }
    }
    for (const action of seed.actions ?? []) {
      this.actions.set(action.actionId, structuredClone(action));
    }
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  private nowIso(): string {
    this.seq += 1;
    return new Date(Date.UTC(2026, 10, 30, 8, 0, this.seq)).toISOString();
  }

  private validateDraft(draft: GoalDraft): GoalDraftValidation {
    const issues: string[] = [];
    if (!draft.title.trim()) issues.push('请补充目标名称。');
    if (draft.constraints.status !== 'confirmed') issues.push('请澄清并确认目标约束。');
    if (draft.clarifyingQuestions.length > 0) issues.push('仍有待澄清问题，请先完成澄清。');
    if (draft.attributes.length === 0) issues.push('请至少定义一个目标属性。');
    return { ready: issues.length === 0, issues };
  }

  private ensurePlannedActionRecord(action: WeeklyPlanAction, weekStart: string) {
    const existing = this.actions.get(action.actionId);
    if (existing) {
      if (!existing.weekStarts.includes(weekStart)) {
        existing.weekStarts.push(weekStart);
      }
      existing.scheduledDate = action.scheduledDate;
      return;
    }
    this.actions.set(action.actionId, {
      actionId: action.actionId,
      title: action.title,
      description: action.description,
      source: 'planned',
      scheduledDate: action.scheduledDate,
      performedOn: null,
      submittedAt: null,
      goals: structuredClone(action.goals),
      goalIds: [...action.goalIds],
      attributeIds: [...action.attributeIds],
      weekStarts: [weekStart],
      completion: null,
    });
  }

  private buildWeeklyPlanBundle(weekStart: string): WeeklyPlanBundle {
    const versions = (this.weeklyPlans.get(weekStart) ?? []).map(item => structuredClone(item));
    const latest = versions.at(-1) ?? null;
    const draft = latest?.status === 'draft' ? latest : null;
    const activePlan = [...versions].reverse().find(item => item.status === 'confirmed') ?? null;
    const goalGens = [...this.goalGenerations.values()]
      .filter(item => item.weekStart === weekStart)
      .map(item => structuredClone(item));

    let status: WeeklyPlanGeneration['status'] = 'not_started';
    if (goalGens.some(item => item.status === 'failed')) status = 'failed';
    else if (goalGens.some(item => item.status === 'generating')) status = 'generating';
    else if (goalGens.some(item => item.status === 'ready') || versions.length > 0) status = 'ready';

    const failedError = goalGens.find(item => item.status === 'failed')?.error ?? null;

    return {
      weekStart,
      plan: latest,
      draft,
      activePlan,
      activeRevision: activePlan?.revision ?? null,
      versions,
      generation: {
        status,
        weekStart,
        error: failedError,
        planId: latest?.id ?? null,
        updatedAt: latest?.createdAt ?? null,
        goals: goalGens,
      },
    };
  }

  private buildFirstWeekDraft(goal: Goal, weekStart: string): WeeklyPlan {
    const existing = this.weeklyPlans.get(weekStart) ?? [];
    const nextRevision = (existing.at(-1)?.revision ?? 0) + 1;
    const activeRevision = [...existing].reverse().find(item => item.status === 'confirmed')?.revision ?? null;
    const planId = existing[0]?.id ?? this.nextId('plan');
    const firstAttr = goal.attributes[0];

    const newAction: WeeklyPlanAction = {
      actionId: this.nextId('act'),
      title: `推进「${goal.title}」首个行动`,
      description: `围绕「${firstAttr.name}」完成一次可执行练习并记录反馈。`,
      scheduledDate: weekStart,
      goalIds: [goal.id],
      attributeIds: [firstAttr.id],
      goals: [{ id: goal.id, title: goal.title, attributes: [{ id: firstAttr.id, name: firstAttr.name }] }],
    };

    const previousActions = existing.at(-1)?.actions ?? [];
    const plan: WeeklyPlan = {
      id: planId,
      weekStart,
      revision: nextRevision,
      activeRevision,
      status: 'draft',
      actions: [...previousActions.map(item => structuredClone(item)), newAction],
      reply: `已为「${goal.title}」生成 ${weekStart} 周规划草稿。`,
      userMessage: null,
      createdAt: this.nowIso(),
    };
    this.weeklyPlans.set(weekStart, [...existing, plan]);
    return structuredClone(plan);
  }

  /** Helper for tests to simulate external revision bumps before the client acts. */
  bumpGoalDraftRevisionExternally(draftId: string, newTitle?: string): void {
    const draft = this.drafts.get(draftId);
    if (!draft) throw new Error('Draft not found');
    draft.revision += 1;
    if (newTitle) draft.title = newTitle;
  }

  /** Helper for tests to simulate external weekly plan revision bumps. */
  bumpWeeklyPlanRevisionExternally(weekStart: string): void {
    const versions = this.weeklyPlans.get(weekStart) ?? [];
    const latest = versions.at(-1);
    if (!latest) throw new Error('Weekly plan not found');
    const bumped: WeeklyPlan = {
      ...structuredClone(latest),
      revision: latest.revision + 1,
      status: 'draft',
      reply: '外部已更新了草稿版本。',
      createdAt: this.nowIso(),
    };
    this.weeklyPlans.set(weekStart, [...versions, bumped]);
  }

  async createGoalDraft(message: string): Promise<GoalDraftResult> {
    const trimmed = message.trim();
    if (!trimmed) throw new GatewayError('bad_request', '请输入目标意图。', { status: 400 });

    const now = this.nowIso();
    const hasConstraintCue = /每天|每周|个月|分钟|小时|无额外限制/.test(trimmed);
    const reply = hasConstraintCue
      ? '已整理好目标描述、约束与评估属性，请核对后确认启用。'
      : '请问你希望在多久内达成，以及每周能投入多少时间？';

    const draft: GoalDraft = {
      id: this.nextId('draft'),
      revision: 1,
      sourceIntent: trimmed,
      title: trimmed.length > 20 ? `${trimmed.slice(0, 20)}…` : trimmed,
      description: `围绕「${trimmed}」建立可持续评估的长期目标。`,
      constraints: hasConstraintCue
        ? { status: 'confirmed', items: [trimmed] }
        : { status: 'needs_clarification', items: [] },
      attributes: [
        { name: '核心能力', description: `衡量「${trimmed}」的核心进步维度` },
      ],
      clarifyingQuestions: hasConstraintCue ? [] : ['希望在多长时间内达成？每周可投入多少时间？'],
      transcript: [
        { role: 'user', message: trimmed, createdAt: now },
        { role: 'assistant', message: reply, createdAt: now },
      ],
      state: 'draft',
      confirmedGoalId: null,
      updatedAt: now,
    };

    this.drafts.set(draft.id, draft);
    return {
      draft: structuredClone(draft),
      reply,
      validation: this.validateDraft(draft),
    };
  }

  async sendGoalDraftMessage(draftId: string, message: string, revision: number): Promise<GoalDraftResult> {
    const draft = this.drafts.get(draftId);
    if (!draft) throw new GatewayError('not_found', '找不到目标草稿。', { status: 404 });
    if (draft.revision !== revision) {
      throw new GatewayError('conflict', '目标草稿版本已更新，请先核对最新内容。', { status: 409 });
    }

    const trimmed = message.trim();
    if (!trimmed) throw new GatewayError('bad_request', '请输入补充或修改内容。', { status: 400 });

    const now = this.nowIso();
    draft.revision += 1;
    draft.constraints = {
      status: 'confirmed',
      items: Array.from(new Set([...draft.constraints.items, trimmed])),
    };
    draft.clarifyingQuestions = [];
    const reply = '已更新目标约束与属性，现在可以确认启用目标。';
    draft.transcript.push(
      { role: 'user', message: trimmed, createdAt: now },
      { role: 'assistant', message: reply, createdAt: now },
    );
    draft.updatedAt = now;

    return {
      draft: structuredClone(draft),
      reply,
      validation: this.validateDraft(draft),
    };
  }

  async getGoalDraft(draftId: string): Promise<GoalDraftSnapshot> {
    const draft = this.drafts.get(draftId);
    if (!draft) throw new GatewayError('not_found', '找不到目标草稿。', { status: 404 });
    return {
      draft: structuredClone(draft),
      validation: this.validateDraft(draft),
    };
  }

  async deleteGoalDraft(draftId: string): Promise<{ id: string }> {
    const draft = this.drafts.get(draftId);
    if (!draft) throw new GatewayError('not_found', '找不到目标草稿。', { status: 404 });
    if (draft.state === 'confirmed') {
      throw new GatewayError('conflict', '已启用的目标草稿不能清除。', { status: 409 });
    }
    this.drafts.delete(draftId);
    return { id: draftId };
  }

  async confirmGoalDraft(draftId: string, revision: number): Promise<GoalConfirmationResult> {
    const draft = this.drafts.get(draftId);
    if (!draft) throw new GatewayError('not_found', '找不到目标草稿。', { status: 404 });
    if (draft.revision !== revision) {
      throw new GatewayError('conflict', '草稿版本已过期，请重新读取后再确认。', { status: 409 });
    }

    const validation = this.validateDraft(draft);
    if (!validation.ready) {
      throw new GatewayError('validation', '目标草稿尚未通过确认校验。', {
        status: 422,
        issues: validation.issues,
      });
    }

    let goal: Goal;
    if (draft.state === 'confirmed' && draft.confirmedGoalId) {
      goal = this.goals.get(draft.confirmedGoalId)!;
    } else {
      const goalId = this.nextId('goal');
      goal = {
        id: goalId,
        sourceDraftId: draft.id,
        sourceIntent: draft.sourceIntent,
        title: draft.title,
        description: draft.description,
        constraints: structuredClone(draft.constraints),
        attributes: draft.attributes.map(attr => ({
          id: attr.id ?? this.nextId('attr'),
          name: attr.name,
          description: attr.description,
          progress: 0,
        })),
        state: 'enabled',
        createdAt: this.nowIso(),
      };
      this.goals.set(goalId, goal);
      draft.state = 'confirmed';
      draft.confirmedGoalId = goalId;
      draft.updatedAt = this.nowIso();
    }

    const genKey = `${goal.id}:${this.currentWeekStart}`;
    const existingGen = this.goalGenerations.get(genKey);

    let generation: WeeklyPlanGeneration;
    if (existingGen?.status === 'ready') {
      generation = structuredClone(existingGen);
    } else if (this.nextConfirmPlanStatus === 'failed') {
      generation = {
        status: 'failed',
        goalId: goal.id,
        weekStart: this.currentWeekStart,
        attempts: (existingGen?.attempts ?? 0) + 1,
        error: 'Agent 生成首周规划超时，请稍后重试。',
        planId: null,
        updatedAt: this.nowIso(),
      };
      this.goalGenerations.set(genKey, generation);
    } else if (this.nextConfirmPlanStatus === 'generating') {
      generation = {
        status: 'generating',
        goalId: goal.id,
        weekStart: this.currentWeekStart,
        attempts: (existingGen?.attempts ?? 0) + 1,
        error: null,
        planId: null,
        updatedAt: this.nowIso(),
      };
      this.goalGenerations.set(genKey, generation);
    } else {
      const plan = this.buildFirstWeekDraft(goal, this.currentWeekStart);
      generation = {
        status: 'ready',
        goalId: goal.id,
        weekStart: this.currentWeekStart,
        attempts: (existingGen?.attempts ?? 0) + 1,
        error: null,
        planId: plan.id,
        updatedAt: this.nowIso(),
        plan,
      };
      this.goalGenerations.set(genKey, generation);
    }

    return {
      goalId: goal.id,
      weekStart: this.currentWeekStart,
      goal: structuredClone(goal),
      weeklyPlanGeneration: structuredClone(generation),
    };
  }

  async listGoals(): Promise<Goal[]> {
    return [...this.goals.values()].reverse().map(goal => structuredClone(goal));
  }

  async getGoal(goalId: string): Promise<Goal> {
    const goal = this.goals.get(goalId);
    if (!goal) throw new GatewayError('not_found', '找不到长期目标。', { status: 404 });
    return structuredClone(goal);
  }

  async getGoalWeeklyPlans(goalId: string, weekStart = this.currentWeekStart): Promise<GoalWeeklyPlansBundle> {
    const goal = this.goals.get(goalId);
    if (!goal) throw new GatewayError('not_found', '找不到长期目标。', { status: 404 });

    const genKey = `${goalId}:${weekStart}`;
    let generation = this.goalGenerations.get(genKey);

    if (generation?.status === 'generating') {
      if (this.pollsUntilReady > 0) {
        this.pollsUntilReady -= 1;
      } else {
        const plan = this.buildFirstWeekDraft(goal, weekStart);
        generation = {
          status: 'ready',
          goalId,
          weekStart,
          attempts: generation.attempts,
          error: null,
          planId: plan.id,
          updatedAt: this.nowIso(),
          plan,
        };
        this.goalGenerations.set(genKey, generation);
      }
    }

    const bundle = this.buildWeeklyPlanBundle(weekStart);
    return {
      generation: structuredClone(
        generation ?? {
          status: 'not_started',
          goalId,
          weekStart,
          attempts: 0,
          error: null,
          planId: null,
          updatedAt: null,
        },
      ),
      plan: bundle.plan,
      draft: bundle.draft,
      activePlan: bundle.activePlan,
      activeRevision: bundle.activeRevision,
      versions: bundle.versions,
    };
  }

  async retryGoalWeeklyPlan(goalId: string, weekStart = this.currentWeekStart): Promise<GoalWeeklyPlanRetryResult> {
    const goal = this.goals.get(goalId);
    if (!goal) throw new GatewayError('not_found', '找不到长期目标。', { status: 404 });

    this.nextConfirmPlanStatus = 'ready';
    const plan = this.buildFirstWeekDraft(goal, weekStart);
    const genKey = `${goalId}:${weekStart}`;
    const prev = this.goalGenerations.get(genKey);
    const generation: WeeklyPlanGeneration = {
      status: 'ready',
      goalId,
      weekStart,
      attempts: (prev?.attempts ?? 0) + 1,
      error: null,
      planId: plan.id,
      updatedAt: this.nowIso(),
    };
    this.goalGenerations.set(genKey, generation);
    return {
      generation: structuredClone(generation),
      plan,
    };
  }

  async listAttributeContributions(goalId: string, attributeId: string): Promise<AttributeContributionRecord[]> {
    const goal = this.goals.get(goalId);
    if (!goal || !goal.attributes.some(attr => attr.id === attributeId)) {
      throw new GatewayError('not_found', '找不到目标属性。', { status: 404 });
    }
    return (this.contributions.get(`${goalId}:${attributeId}`) ?? []).map(item => structuredClone(item));
  }

  async getWeeklyPlan(weekStart: string): Promise<WeeklyPlanBundle> {
    return this.buildWeeklyPlanBundle(weekStart);
  }

  async sendWeeklyPlanMessage(weekStart: string, message: string, revision: number): Promise<WeeklyPlanDraftMessageResult> {
    const versions = this.weeklyPlans.get(weekStart) ?? [];
    const latest = versions.at(-1);
    if (!latest) throw new GatewayError('not_found', '找不到该周规划。', { status: 404 });
    if (latest.revision !== revision) {
      throw new GatewayError('conflict', '周规划版本已更新，请重新读取后再修改。', { status: 409 });
    }

    const updatedActions = latest.actions.map((action, index) => {
      if (index === 0 && /周三/.test(message)) {
        return { ...structuredClone(action), scheduledDate: addDays(weekStart, 2) };
      }
      return structuredClone(action);
    });

    const nextPlan: WeeklyPlan = {
      id: latest.id,
      weekStart,
      revision: latest.revision + 1,
      activeRevision: [...versions].reverse().find(item => item.status === 'confirmed')?.revision ?? null,
      status: 'draft',
      actions: updatedActions,
      reply: `已按意见「${message.trim()}」调整 ${weekStart} 周规划草稿。`,
      userMessage: message.trim(),
      createdAt: this.nowIso(),
    };
    this.weeklyPlans.set(weekStart, [...versions, nextPlan]);
    const bundle = this.buildWeeklyPlanBundle(weekStart);

    return {
      weekStart,
      plan: structuredClone(nextPlan),
      reply: nextPlan.reply,
      generation: bundle.generation,
    };
  }

  async restoreWeeklyPlanDraft(weekStart: string, revision: number): Promise<WeeklyPlanBundle> {
    const versions = this.weeklyPlans.get(weekStart) ?? [];
    const target = versions.find(item => item.revision === revision);
    if (!target) throw new GatewayError('not_found', '找不到要恢复的周规划版本。', { status: 404 });

    const latest = versions.at(-1)!;
    if (latest.revision !== revision) {
      for (const version of versions) {
        if (version.status === 'draft') version.status = 'superseded';
      }
      const nextPlan: WeeklyPlan = {
        ...structuredClone(target),
        revision: latest.revision + 1,
        status: 'draft',
        reply: target.reply || `已恢复至 v${revision} 的规划内容。`,
      };
      this.weeklyPlans.set(weekStart, [...versions, nextPlan]);
    }

    return this.buildWeeklyPlanBundle(weekStart);
  }

  async confirmWeeklyPlan(weekStart: string, revision: number): Promise<WeeklyPlanBundle> {
    const versions = this.weeklyPlans.get(weekStart) ?? [];
    const target = versions.find(item => item.revision === revision);
    if (!target) throw new GatewayError('not_found', '找不到该周规划版本。', { status: 404 });

    const latest = versions.at(-1)!;
    if (target.status === 'confirmed' && latest.revision === revision) {
      return this.buildWeeklyPlanBundle(weekStart);
    }
    if (latest.revision !== revision) {
      throw new GatewayError('conflict', '周规划已有更新版本，请重新读取后再确认。', { status: 409 });
    }

    for (const version of versions) {
      if (version.status === 'confirmed') version.status = 'superseded';
    }
    target.status = 'confirmed';
    target.activeRevision = target.revision;
    for (const action of target.actions) {
      this.ensurePlannedActionRecord(action, weekStart);
    }
    return this.buildWeeklyPlanBundle(weekStart);
  }

  async getCalendarMonth(month: string, timeZone = this.timeZone): Promise<CalendarMonth> {
    const dates = new Set<string>();
    for (const [weekStart, versions] of this.weeklyPlans.entries()) {
      const active = [...versions].reverse().find(item => item.status === 'confirmed');
      if (!active) continue;
      for (const action of active.actions) {
        if (action.scheduledDate.startsWith(month)) {
          dates.add(action.scheduledDate);
        }
      }
      void weekStart;
    }
    for (const action of this.actions.values()) {
      if (action.source === 'unplanned' && action.performedOn?.startsWith(month)) {
        dates.add(action.performedOn);
      }
    }
    return {
      month,
      timeZone,
      dates: [...dates].sort(),
    };
  }

  async getCalendarDay(date: string, timeZone = this.timeZone): Promise<CalendarDay> {
    const byActionId = new Map<string, CalendarAction>();
    for (const versions of this.weeklyPlans.values()) {
      const active = [...versions].reverse().find(item => item.status === 'confirmed');
      if (!active) continue;
      for (const item of active.actions) {
        if (item.scheduledDate !== date) continue;
        const stored = this.actions.get(item.actionId);
        byActionId.set(item.actionId, {
          actionId: item.actionId,
          title: item.title,
          description: item.description,
          scheduledDate: item.scheduledDate,
          performedOn: stored?.performedOn ?? null,
          submittedAt: stored?.submittedAt ?? null,
          source: 'planned',
          goals: structuredClone(item.goals),
          completion: stored?.completion ?? null,
        });
      }
    }

    for (const action of this.actions.values()) {
      if (action.source === 'unplanned' && action.performedOn === date) {
        byActionId.set(action.actionId, {
          actionId: action.actionId,
          title: action.title,
          description: action.description,
          scheduledDate: null,
          performedOn: action.performedOn,
          submittedAt: action.submittedAt,
          source: 'unplanned',
          goals: structuredClone(action.goals),
          completion: action.completion,
        });
      }
    }

    return {
      date,
      timeZone,
      actions: [...byActionId.values()],
    };
  }

  async submitActionFeedback(input: SubmitActionFeedbackInput): Promise<ActionFeedback> {
    const trimmed = input.message.trim();
    if (!trimmed) throw new GatewayError('bad_request', '请输入反馈内容。', { status: 400 });
    if (!input.idempotencyKey.trim()) throw new GatewayError('bad_request', '缺少幂等键。', { status: 400 });

    const fingerprint = JSON.stringify({
      message: trimmed,
      actionId: input.actionId ?? null,
      performedOn: input.performedOn ?? null,
    });
    const cached = this.idempotencyCache.get(input.idempotencyKey);
    if (cached) {
      if (cached.fingerprint !== fingerprint) {
        throw new GatewayError('conflict', '幂等键重复但反馈内容不一致。', { status: 409 });
      }
      return { ...structuredClone(cached.feedback), idempotent: true };
    }

    const submittedAt = this.nowIso();
    const completion = /部分|一半|前两段|未全部/.test(trimmed) ? 0.5 : 1;
    const confidence = 0.85;

    let feedback: ActionFeedback;
    if (input.actionId) {
      const action = this.actions.get(input.actionId);
      if (!action) throw new GatewayError('not_found', '找不到对应行动。', { status: 404 });

      const performedOn = input.performedOn ?? this.today;
      action.performedOn = performedOn;
      action.submittedAt = submittedAt;
      action.completion = Math.max(action.completion ?? 0, completion);

      const feedbackId = this.nextId('fb');
      const deltas = this.applyIncrementalContributions({
        action,
        feedbackId,
        message: trimmed,
        performedOn,
        submittedAt,
        completion,
        confidence,
      });

      feedback = {
        id: feedbackId,
        kind: 'planned_action',
        source: 'planned',
        actionId: action.actionId,
        message: trimmed,
        performedOn,
        submittedAt,
        assessment: {
          completion,
          confidence,
          reply: completion < 1 ? '已记录部分完成进展。' : '已完成本次行动。',
        },
        contributions: deltas,
        action: {
          actionId: action.actionId,
          title: action.title,
          description: action.description,
          source: action.source,
          scheduledDate: action.scheduledDate,
          performedOn: action.performedOn,
          goals: structuredClone(action.goals),
          goalIds: [...action.goalIds],
          attributeIds: [...action.attributeIds],
        },
        misc: null,
        idempotent: false,
      };
      this.appendFeedbackHistory(action.actionId, feedback);
    } else if (/杂项|无关|买菜|取快递|家务|琐事/.test(trimmed)) {
      const feedbackId = this.nextId('fb');
      const performedOn = input.performedOn ?? this.today;
      feedback = {
        id: feedbackId,
        kind: 'misc',
        source: 'misc',
        actionId: null,
        message: trimmed,
        performedOn,
        submittedAt,
        assessment: {
          completion: 1,
          confidence: 0.9,
          reply: '这件事未发现与当前长期目标属性有直接收益，已记入杂项。',
        },
        contributions: [],
        action: null,
        misc: {
          id: feedbackId,
          title: trimmed.length > 100 ? trimmed.slice(0, 100) : trimmed,
          message: trimmed,
          performedOn,
          submittedAt,
        },
        idempotent: false,
      };
    } else {
      const enabledGoals = [...this.goals.values()];
      if (enabledGoals.length === 0) {
        const feedbackId = this.nextId('fb');
        const performedOn = input.performedOn ?? this.today;
        feedback = {
          id: feedbackId,
          kind: 'misc',
          source: 'misc',
          actionId: null,
          message: trimmed,
          performedOn,
          submittedAt,
          assessment: { completion: 1, confidence: 0.8, reply: '当前尚无已启用长期目标，已记入杂项。' },
          contributions: [],
          action: null,
          misc: { id: feedbackId, title: trimmed, message: trimmed, performedOn, submittedAt },
          idempotent: false,
        };
      } else {
        const linkedGoal = enabledGoals[0];
        const linkedAttr = linkedGoal.attributes[0];
        const actionId = this.nextId('act');
        const performedOn = input.performedOn ?? this.today;
        const action: StoredAction = {
          actionId,
          title: trimmed.length > 24 ? `${trimmed.slice(0, 24)}…` : trimmed,
          description: trimmed,
          source: 'unplanned',
          scheduledDate: null,
          performedOn,
          submittedAt,
          goals: [{ id: linkedGoal.id, title: linkedGoal.title, attributes: [{ id: linkedAttr.id, name: linkedAttr.name }] }],
          goalIds: [linkedGoal.id],
          attributeIds: [linkedAttr.id],
          weekStarts: [],
          completion,
        };
        this.actions.set(actionId, action);

        const feedbackId = this.nextId('fb');
        const deltas = this.applyIncrementalContributions({
          action,
          feedbackId,
          message: trimmed,
          performedOn,
          submittedAt,
          completion,
          confidence,
        });

        feedback = {
          id: feedbackId,
          kind: 'unplanned_action',
          source: 'unplanned',
          actionId,
          message: trimmed,
          performedOn,
          submittedAt,
          assessment: {
            completion,
            confidence,
            reply: `已识别为对「${linkedAttr.name}」有收益的计划外行动。`,
          },
          contributions: deltas,
          action: {
            actionId,
            title: action.title,
            description: action.description,
            source: 'unplanned',
            scheduledDate: null,
            performedOn,
            goals: structuredClone(action.goals),
            goalIds: [...action.goalIds],
            attributeIds: [...action.attributeIds],
          },
          misc: null,
          idempotent: false,
        };
        this.appendFeedbackHistory(actionId, feedback);
      }
    }

    this.feedbacks.set(feedback.id, feedback);
    this.idempotencyCache.set(input.idempotencyKey, { fingerprint, feedback });
    return structuredClone(feedback);
  }

  private applyIncrementalContributions(params: {
    action: StoredAction;
    feedbackId: string;
    message: string;
    performedOn: string | null;
    submittedAt: string;
    completion: number;
    confidence: number;
  }): AttributeContributionDelta[] {
    const deltas: AttributeContributionDelta[] = [];
    for (const goalSummary of params.action.goals) {
      const goal = this.goals.get(goalSummary.id);
      if (!goal) continue;
      for (const attrSummary of goalSummary.attributes) {
        const attr = goal.attributes.find(item => item.id === attrSummary.id);
        if (!attr) continue;
        const capKey = `${params.action.actionId}:${goal.id}:${attr.id}`;
        const prevTotal = this.actionAttrTotals.get(capKey) ?? 0;
        const targetTotal = Math.round(params.completion * 10);
        const deltaAmount = Math.max(0, targetTotal - prevTotal);
        if (deltaAmount <= 0) continue;

        const nextCumulative = prevTotal + deltaAmount;
        this.actionAttrTotals.set(capKey, nextCumulative);
        attr.progress += deltaAmount;

        const contribId = this.nextId('contrib');
        const record: AttributeContributionRecord = {
          id: contribId,
          actionId: params.action.actionId,
          goalId: goal.id,
          attributeId: attr.id,
          amount: deltaAmount,
          cumulativeAmount: nextCumulative,
          feedbackId: params.feedbackId,
          message: params.message,
          performedOn: params.performedOn,
          submittedAt: params.submittedAt,
          assessment: {
            completion: params.completion,
            confidence: params.confidence,
            reply: params.completion < 1 ? '部分完成增量计入。' : '完整计入属性贡献。',
          },
        };
        const listKey = `${goal.id}:${attr.id}`;
        const list = this.contributions.get(listKey) ?? [];
        list.push(record);
        this.contributions.set(listKey, list);

        deltas.push({
          id: contribId,
          goalId: goal.id,
          attributeId: attr.id,
          amount: deltaAmount,
          cumulativeAmount: nextCumulative,
        });
      }
    }
    return deltas;
  }

  private appendFeedbackHistory(actionId: string, feedback: ActionFeedback): void {
    const list = this.actionFeedbackIds.get(actionId) ?? [];
    list.push(feedback.id);
    this.actionFeedbackIds.set(actionId, list);
  }

  async getActionFeedback(feedbackId: string): Promise<ActionFeedback> {
    const item = this.feedbacks.get(feedbackId);
    if (!item) throw new GatewayError('not_found', '找不到反馈记录。', { status: 404 });
    return structuredClone(item);
  }

  async getAction(actionId: string): Promise<ActionDetail> {
    const action = this.actions.get(actionId);
    if (!action) throw new GatewayError('not_found', '找不到行动记录。', { status: 404 });
    const fbIds = this.actionFeedbackIds.get(actionId) ?? [];
    return {
      ...structuredClone(action),
      feedback: fbIds.map(id => structuredClone(this.feedbacks.get(id)!)),
    };
  }

  async createWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot> {
    const existing = this.reviews.get(weekStart);
    if (existing) {
      const nextWeekPlan = existing.planId ? this.buildWeeklyPlanBundle(existing.nextWeekStart) : null;
      return { review: structuredClone(existing), nextWeekPlan };
    }

    const bundle = this.buildWeeklyPlanBundle(weekStart);
    if (!bundle.activePlan) {
      throw new GatewayError('conflict', '该周还没有已确认的每周规划，无法生成复盘。', { status: 409 });
    }

    const now = this.nowIso();
    const review: WeeklyReview = {
      id: this.nextId('review'),
      weekStart,
      status: 'awaiting_feedback',
      summary: `第 ${weekStart} 周共安排 ${bundle.activePlan.actions.length} 项计划内行动。`,
      weekFeedback: null,
      nextWeekFeedback: null,
      nextWeekStart: addDays(weekStart, 7),
      planId: null,
      revision: null,
      canSubmitFeedback: true,
      createdAt: now,
      updatedAt: now,
    };
    this.reviews.set(weekStart, review);
    return { review: structuredClone(review), nextWeekPlan: null };
  }

  async getWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot> {
    const review = this.reviews.get(weekStart);
    if (!review) throw new GatewayError('not_found', '尚未生成该周复盘。', { status: 404 });
    const nextWeekPlan = review.planId ? this.buildWeeklyPlanBundle(review.nextWeekStart) : null;
    return { review: structuredClone(review), nextWeekPlan };
  }

  async submitWeeklyReviewFeedback(weekStart: string, input: WeeklyReviewFeedbackInput): Promise<WeeklyReviewSnapshot> {
    const review = this.reviews.get(weekStart);
    if (!review) throw new GatewayError('not_found', '尚未生成该周复盘。', { status: 404 });
    if (!review.canSubmitFeedback) {
      throw new GatewayError('conflict', '该周复盘已生成下周规划草稿。', { status: 409 });
    }

    const weekFeedback = 'weekFeedback' in input ? input.weekFeedback.trim() : input.message.trim();
    const nextWeekFeedback = 'nextWeekFeedback' in input ? input.nextWeekFeedback.trim() : input.message.trim();
    if (!weekFeedback || !nextWeekFeedback) {
      throw new GatewayError('bad_request', '请填写本周与下周复盘意见。', { status: 400 });
    }

    const currentBundle = this.buildWeeklyPlanBundle(weekStart);
    const unfinished = (currentBundle.activePlan?.actions ?? []).filter(item => {
      const stored = this.actions.get(item.actionId);
      return (stored?.completion ?? 0) < 1;
    });

    const nextWeekStart = review.nextWeekStart;
    const nextVersions = this.weeklyPlans.get(nextWeekStart) ?? [];
    const nextPlan: WeeklyPlan = {
      id: nextVersions[0]?.id ?? this.nextId('plan'),
      weekStart: nextWeekStart,
      revision: (nextVersions.at(-1)?.revision ?? 0) + 1,
      activeRevision: [...nextVersions].reverse().find(item => item.status === 'confirmed')?.revision ?? null,
      status: 'draft',
      actions: unfinished.map((item, index) => ({
        ...structuredClone(item),
        scheduledDate: addDays(nextWeekStart, index % 5),
      })),
      reply: `已结合本周复盘延续 ${unfinished.length} 项未完成行动生成下周规划草稿。`,
      userMessage: nextWeekFeedback,
      createdAt: this.nowIso(),
    };
    this.weeklyPlans.set(nextWeekStart, [...nextVersions, nextPlan]);

    review.status = 'draft_generated';
    review.weekFeedback = weekFeedback;
    review.nextWeekFeedback = nextWeekFeedback;
    review.planId = nextPlan.id;
    review.revision = nextPlan.revision;
    review.canSubmitFeedback = false;
    review.updatedAt = this.nowIso();

    return {
      review: structuredClone(review),
      nextWeekPlan: this.buildWeeklyPlanBundle(nextWeekStart),
    };
  }
}
