import { GatewayError, gatewayErrorFromHttp } from './errors';
import type {
  ActionDetail,
  ActionFeedback,
  ActionGoalSummary,
  AttributeContributionRecord,
  CalendarAction,
  CalendarDay,
  CalendarMonth,
  Goal,
  GoalConfirmationResult,
  GoalDraftResult,
  GoalDraftSnapshot,
  GoalWeeklyPlanRetryResult,
  GoalWeeklyPlansBundle,
  LinkedActionSummary,
  SubmitActionFeedbackInput,
  V2Gateway,
  WeeklyPlan,
  WeeklyPlanAction,
  WeeklyPlanBundle,
  WeeklyPlanDraftMessageResult,
  WeeklyReview,
  WeeklyReviewFeedbackInput,
  WeeklyReviewSnapshot,
} from './types';

type RawWeeklyPlanAction = {
  id?: string;
  actionId?: string;
  title: string;
  description: string;
  date?: string;
  scheduledDate?: string;
  goalIds: string[];
  attributeIds: string[];
  goals: ActionGoalSummary[];
};

type RawWeeklyPlan = Omit<WeeklyPlan, 'actions'> & {
  actions: RawWeeklyPlanAction[];
};

type RawWeeklyPlanBundle = Omit<WeeklyPlanBundle, 'plan' | 'draft' | 'activePlan' | 'versions'> & {
  plan: RawWeeklyPlan | null;
  draft: RawWeeklyPlan | null;
  activePlan: RawWeeklyPlan | null;
  versions: RawWeeklyPlan[];
};

type RawLinkedActionSummary = Omit<LinkedActionSummary, 'actionId'> & {
  id?: string;
  actionId?: string;
};

type RawActionFeedback = Omit<ActionFeedback, 'action'> & {
  action: RawLinkedActionSummary | null;
  feedback?: RawActionFeedback;
  idempotent?: boolean;
};

type RawCalendarAction = Omit<CalendarAction, 'completion'> & {
  completion?: number | null;
  completionFraction?: number | null;
};

type RawActionDetail = Omit<ActionDetail, 'actionId' | 'completion' | 'weekStarts' | 'feedback'> & {
  id?: string;
  actionId?: string;
  completion?: number | null;
  completionFraction?: number | null;
  weekStarts?: string[];
  action?: RawActionDetail;
  feedback?: RawActionFeedback[];
};

type RawWeeklyReviewPayload = WeeklyReview & {
  review?: WeeklyReview;
  nextWeekPlan?: RawWeeklyPlanBundle | null;
};

export type HttpV2AdapterOptions = {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  getTimeZone?: () => string;
};

function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  } catch {
    return 'Asia/Shanghai';
  }
}

function normalizeWeeklyPlanAction(raw: RawWeeklyPlanAction): WeeklyPlanAction {
  return {
    actionId: raw.actionId ?? raw.id ?? '',
    title: raw.title,
    description: raw.description,
    scheduledDate: raw.scheduledDate ?? raw.date ?? '',
    goalIds: raw.goalIds ?? [],
    attributeIds: raw.attributeIds ?? [],
    goals: raw.goals ?? [],
  };
}

function normalizeWeeklyPlan(raw: RawWeeklyPlan): WeeklyPlan {
  return {
    id: raw.id,
    weekStart: raw.weekStart,
    revision: raw.revision,
    activeRevision: raw.activeRevision ?? null,
    status: raw.status,
    actions: (raw.actions ?? []).map(normalizeWeeklyPlanAction),
    reply: raw.reply,
    userMessage: raw.userMessage ?? null,
    createdAt: raw.createdAt,
  };
}

function normalizeWeeklyPlanBundle(raw: RawWeeklyPlanBundle): WeeklyPlanBundle {
  return {
    weekStart: raw.weekStart,
    plan: raw.plan ? normalizeWeeklyPlan(raw.plan) : null,
    draft: raw.draft ? normalizeWeeklyPlan(raw.draft) : null,
    activePlan: raw.activePlan ? normalizeWeeklyPlan(raw.activePlan) : null,
    activeRevision: raw.activeRevision ?? null,
    versions: (raw.versions ?? []).map(normalizeWeeklyPlan),
    generation: {
      ...raw.generation,
      goals: (raw.generation?.goals ?? []).map(item => ({
        ...item,
        plan: item.plan ? normalizeWeeklyPlan(item.plan as unknown as RawWeeklyPlan) : undefined,
      })),
    },
  };
}

function normalizeLinkedAction(raw: RawLinkedActionSummary | null): LinkedActionSummary | null {
  if (!raw) return null;
  return {
    actionId: raw.actionId ?? raw.id ?? '',
    title: raw.title,
    description: raw.description,
    source: raw.source,
    scheduledDate: raw.scheduledDate ?? null,
    performedOn: raw.performedOn ?? null,
    goals: raw.goals ?? [],
    goalIds: raw.goalIds ?? [],
    attributeIds: raw.attributeIds ?? [],
  };
}

function normalizeActionFeedback(raw: RawActionFeedback): ActionFeedback {
  const source = raw.feedback ?? raw;
  return {
    id: source.id,
    kind: source.kind,
    source: source.source,
    actionId: source.actionId ?? null,
    message: source.message,
    performedOn: source.performedOn ?? null,
    submittedAt: source.submittedAt,
    assessment: source.assessment,
    contributions: source.contributions ?? [],
    action: normalizeLinkedAction(source.action ?? null),
    misc: source.misc ?? null,
    ...(raw.idempotent !== undefined ? { idempotent: raw.idempotent } : {}),
  };
}

function normalizeActionDetail(raw: RawActionDetail): ActionDetail {
  const base = raw.action ?? raw;
  return {
    actionId: base.actionId ?? base.id ?? '',
    title: base.title,
    description: base.description,
    source: base.source,
    scheduledDate: base.scheduledDate ?? null,
    performedOn: base.performedOn ?? null,
    submittedAt: base.submittedAt ?? null,
    goals: base.goals ?? [],
    goalIds: base.goalIds ?? [],
    attributeIds: base.attributeIds ?? [],
    weekStarts: base.weekStarts ?? [],
    completion: base.completion ?? base.completionFraction ?? null,
    feedback: (raw.feedback ?? []).map(normalizeActionFeedback),
  };
}

function normalizeWeeklyReviewSnapshot(raw: RawWeeklyReviewPayload): WeeklyReviewSnapshot {
  const review: WeeklyReview = raw.review ?? {
    id: raw.id,
    weekStart: raw.weekStart,
    status: raw.status,
    summary: raw.summary,
    weekFeedback: raw.weekFeedback ?? null,
    nextWeekFeedback: raw.nextWeekFeedback ?? null,
    nextWeekStart: raw.nextWeekStart,
    planId: raw.planId ?? null,
    revision: raw.revision ?? null,
    canSubmitFeedback: raw.canSubmitFeedback,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
  return {
    review,
    nextWeekPlan: raw.nextWeekPlan ? normalizeWeeklyPlanBundle(raw.nextWeekPlan) : null,
  };
}

/**
 * Production HTTP adapter implementing V2Gateway against `/api/v2/*`.
 * Isolates transport, query timezones, error normalization, and redundant schema fields.
 */
export class HttpV2Adapter implements V2Gateway {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly getTimeZone: () => string;

  constructor(options: HttpV2AdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '/api/v2').replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.getTimeZone = options.getTimeZone ?? defaultTimeZone;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        cache: 'no-store',
        ...init,
        headers,
      });
    } catch (cause) {
      throw new GatewayError(
        'network',
        cause instanceof Error && cause.message ? cause.message : '网络连接失败，请确认后端服务已启动。',
      );
    }

    let payload: unknown = null;
    try {
      const text = await response.text();
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const errorBody = payload && typeof payload === 'object' ? (payload as { error?: unknown; issues?: unknown }) : null;
      throw gatewayErrorFromHttp(response.status, errorBody);
    }

    return payload as T;
  }

  private timeZoneQuery(): string {
    return `timeZone=${encodeURIComponent(this.getTimeZone())}`;
  }

  private async streamDraft(path: string, body: unknown, onReply?: (reply: string) => void): Promise<GoalDraftResult> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw gatewayErrorFromHttp(response.status, payload);
    }
    if (!response.body) throw new Error('响应流不可用。');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: GoalDraftResult | undefined;
    while (true) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      if (chunk.done && buffer) { lines.push(buffer); buffer = ''; }
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === 'reply') onReply?.(event.reply);
        else if (event.type === 'result') result = event.result;
        else if (event.type === 'error') throw gatewayErrorFromHttp(event.status, event);
      }
      if (chunk.done) break;
    }
    if (!result) throw new Error('目标草稿响应未完成，请重试。');
    return result;
  }

  createGoalDraft(message: string, onReply?: (reply: string) => void): Promise<GoalDraftResult> {
    return this.streamDraft('/goal-drafts', { message }, onReply);
  }

  sendGoalDraftMessage(draftId: string, message: string, revision: number, onReply?: (reply: string) => void): Promise<GoalDraftResult> {
    return this.streamDraft(`/goal-drafts/${encodeURIComponent(draftId)}/messages`, { message, revision }, onReply);
  }

  getGoalDraft(draftId: string): Promise<GoalDraftSnapshot> {
    return this.request<GoalDraftSnapshot>(`/goal-drafts/${encodeURIComponent(draftId)}`);
  }

  async deleteGoalDraft(draftId: string): Promise<{ id: string }> {
    await this.request<unknown>(`/goal-drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
    return { id: draftId };
  }

  async confirmGoalDraft(draftId: string, revision: number): Promise<GoalConfirmationResult> {
    const raw = await this.request<
      Omit<GoalConfirmationResult, 'weeklyPlanGeneration'> & {
        weeklyPlanGeneration: Omit<GoalConfirmationResult['weeklyPlanGeneration'], 'plan'> & { plan?: RawWeeklyPlan };
      }
    >(`/goal-drafts/${encodeURIComponent(draftId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ revision }),
    });
    const { plan: rawPlan, ...generationRest } = raw.weeklyPlanGeneration;
    return {
      ...raw,
      weeklyPlanGeneration: {
        ...generationRest,
        ...(rawPlan ? { plan: normalizeWeeklyPlan(rawPlan) } : {}),
      },
    };
  }

  async listGoals(): Promise<Goal[]> {
    const data = await this.request<{ goals: Goal[] }>('/goals');
    return data.goals;
  }

  async getGoal(goalId: string): Promise<Goal> {
    const data = await this.request<{ goal: Goal }>(`/goals/${encodeURIComponent(goalId)}`);
    return data.goal;
  }

  async getGoalWeeklyPlans(goalId: string, weekStart?: string): Promise<GoalWeeklyPlansBundle> {
    const query = weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : '';
    const raw = await this.request<
      Omit<GoalWeeklyPlansBundle, 'plan' | 'draft' | 'activePlan' | 'versions'> & {
        plan: RawWeeklyPlan | null;
        draft: RawWeeklyPlan | null;
        activePlan: RawWeeklyPlan | null;
        versions: RawWeeklyPlan[];
      }
    >(`/goals/${encodeURIComponent(goalId)}/weekly-plans${query}`);

    return {
      generation: raw.generation,
      plan: raw.plan ? normalizeWeeklyPlan(raw.plan) : null,
      draft: raw.draft ? normalizeWeeklyPlan(raw.draft) : null,
      activePlan: raw.activePlan ? normalizeWeeklyPlan(raw.activePlan) : null,
      activeRevision: raw.activeRevision ?? null,
      versions: (raw.versions ?? []).map(normalizeWeeklyPlan),
    };
  }

  async retryGoalWeeklyPlan(goalId: string, weekStart?: string): Promise<GoalWeeklyPlanRetryResult> {
    const raw = await this.request<{ generation: GoalWeeklyPlanRetryResult['generation']; plan: RawWeeklyPlan }>(
      `/goals/${encodeURIComponent(goalId)}/weekly-plans`,
      {
        method: 'POST',
        body: JSON.stringify(weekStart ? { weekStart } : {}),
      },
    );
    return {
      generation: raw.generation,
      plan: normalizeWeeklyPlan(raw.plan),
    };
  }

  async listAttributeContributions(goalId: string, attributeId: string): Promise<AttributeContributionRecord[]> {
    const data = await this.request<{ contributions: AttributeContributionRecord[] }>(
      `/goals/${encodeURIComponent(goalId)}/attributes/${encodeURIComponent(attributeId)}/contributions`,
    );
    return data.contributions;
  }

  async getWeeklyPlan(weekStart: string): Promise<WeeklyPlanBundle> {
    const raw = await this.request<RawWeeklyPlanBundle>(`/weekly-plans/${encodeURIComponent(weekStart)}`);
    return normalizeWeeklyPlanBundle(raw);
  }

  async sendWeeklyPlanMessage(weekStart: string, message: string, revision: number): Promise<WeeklyPlanDraftMessageResult> {
    const raw = await this.request<{
      weekStart: string;
      plan?: RawWeeklyPlan;
      draft?: RawWeeklyPlan;
      reply: string;
      generation: WeeklyPlanBundle['generation'];
    }>(`/weekly-plans/${encodeURIComponent(weekStart)}/draft/messages`, {
      method: 'POST',
      body: JSON.stringify({ message, revision }),
    });
    const plan = normalizeWeeklyPlan((raw.plan ?? raw.draft)!);
    return {
      weekStart: raw.weekStart,
      plan,
      reply: raw.reply,
      generation: raw.generation,
    };
  }

  async restoreWeeklyPlanDraft(weekStart: string, revision: number): Promise<WeeklyPlanBundle> {
    const raw = await this.request<RawWeeklyPlanBundle>(
      `/weekly-plans/${encodeURIComponent(weekStart)}/draft/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ revision }),
      },
    );
    return normalizeWeeklyPlanBundle(raw);
  }

  async confirmWeeklyPlan(weekStart: string, revision: number): Promise<WeeklyPlanBundle> {
    const raw = await this.request<RawWeeklyPlanBundle>(
      `/weekly-plans/${encodeURIComponent(weekStart)}/draft/confirm`,
      {
        method: 'POST',
        body: JSON.stringify({ revision }),
      },
    );
    return normalizeWeeklyPlanBundle(raw);
  }

  getCalendarMonth(month: string, timeZone?: string): Promise<CalendarMonth> {
    const tz = timeZone ? `timeZone=${encodeURIComponent(timeZone)}` : this.timeZoneQuery();
    return this.request<CalendarMonth>(`/calendar/months/${encodeURIComponent(month)}?${tz}`);
  }

  async getCalendarDay(date: string, timeZone?: string): Promise<CalendarDay> {
    const tz = timeZone ? `timeZone=${encodeURIComponent(timeZone)}` : this.timeZoneQuery();
    const raw = await this.request<{ date: string; timeZone: string; actions: RawCalendarAction[] }>(
      `/calendar/days/${encodeURIComponent(date)}?${tz}`,
    );
    return {
      date: raw.date,
      timeZone: raw.timeZone,
      actions: (raw.actions ?? []).map(action => ({
        actionId: action.actionId,
        title: action.title,
        description: action.description,
        scheduledDate: action.scheduledDate ?? null,
        performedOn: action.performedOn ?? null,
        submittedAt: action.submittedAt ?? null,
        source: action.source,
        goals: action.goals ?? [],
        completion: action.completion ?? action.completionFraction ?? null,
      })),
    };
  }

  async submitActionFeedback(input: SubmitActionFeedbackInput): Promise<ActionFeedback> {
    const raw = await this.request<RawActionFeedback>('/action-feedback', {
      method: 'POST',
      body: JSON.stringify({
        message: input.message,
        idempotencyKey: input.idempotencyKey,
        ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
        ...(input.performedOn !== undefined ? { performedOn: input.performedOn } : {}),
      }),
    });
    return normalizeActionFeedback(raw);
  }

  async getActionFeedback(feedbackId: string): Promise<ActionFeedback> {
    const raw = await this.request<RawActionFeedback>(`/action-feedback/${encodeURIComponent(feedbackId)}`);
    return normalizeActionFeedback(raw);
  }

  async getAction(actionId: string): Promise<ActionDetail> {
    const raw = await this.request<RawActionDetail>(`/actions/${encodeURIComponent(actionId)}`);
    return normalizeActionDetail(raw);
  }

  async createWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot> {
    const raw = await this.request<RawWeeklyReviewPayload>('/weekly-reviews', {
      method: 'POST',
      body: JSON.stringify({ weekStart }),
    });
    return normalizeWeeklyReviewSnapshot(raw);
  }

  async getWeeklyReview(weekStart: string): Promise<WeeklyReviewSnapshot> {
    const raw = await this.request<RawWeeklyReviewPayload>(`/weekly-reviews/${encodeURIComponent(weekStart)}`);
    return normalizeWeeklyReviewSnapshot(raw);
  }

  async submitWeeklyReviewFeedback(weekStart: string, input: WeeklyReviewFeedbackInput): Promise<WeeklyReviewSnapshot> {
    const raw = await this.request<RawWeeklyReviewPayload>(
      `/weekly-reviews/${encodeURIComponent(weekStart)}/feedback`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return normalizeWeeklyReviewSnapshot(raw);
  }
}
