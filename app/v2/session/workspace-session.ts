import {
  monthOfDate,
  resolveUserTimeZone,
  todayInTimeZone,
  weekStartForDate,
} from '../domain/calendar';
import {
  createInitialNavigation,
  decodeNavigationFromSearch,
  encodeNavigationToSearch,
  reduceNavigation,
  type NavigationAction,
  type NavigationDefaults,
  type NavigationState,
  type Route,
} from '../domain/navigation';
import { GatewayError, isGatewayError } from '../gateway/errors';
import type {
  ActionDetail,
  ActionFeedback,
  AttributeContributionRecord,
  CalendarDay,
  CalendarMonth,
  Goal,
  GoalDraftSnapshot,
  SubmitActionFeedbackInput,
  V2Gateway,
  WeeklyPlanBundle,
  WeeklyPlanGeneration,
  WeeklyReviewFeedbackInput,
  WeeklyReviewSnapshot,
} from '../gateway/types';

export type SessionIndexStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type SessionUrlSync = {
  readSearch(): string;
  writeSearch(search: string): void;
};

export type GoalConfirmRecovery = {
  goalId: string;
  weekStart: string;
  generation: WeeklyPlanGeneration;
};

export type WorkspaceBusyState = {
  draft: boolean;
  confirmGoal: boolean;
  weeklyPlan: boolean;
  feedback: boolean;
  review: boolean;
};

export type WorkspaceSnapshot = {
  timeZone: string;
  today: string;
  currentWeekStart: string;
  navigation: NavigationState;
  booting: boolean;
  globalError: GatewayError | null;
  goals: Goal[];
  goalDetails: Record<string, Goal>;
  attributeContributions: Record<string, AttributeContributionRecord[]>;
  weeklyPlans: Record<string, WeeklyPlanBundle>;
  weeklyPlanReplies: Record<string, string>;
  weeklyPlanError: GatewayError | null;
  calendarMonths: Record<string, CalendarMonth>;
  calendarDays: Record<string, CalendarDay>;
  actionDetails: Record<string, ActionDetail>;
  activeDraft: GoalDraftSnapshot | null;
  draftReply: string | null;
  pendingDraftMessage: string | null;
  streamingDraftReply: string;
  draftError: GatewayError | null;
  draftConflictNotice: string | null;
  goalConfirmRecovery: GoalConfirmRecovery | null;
  feedbackResult: ActionFeedback | null;
  feedbackError: GatewayError | null;
  recentMiscIds: string[];
  feedbackRecords: Record<string, ActionFeedback>;
  weeklyReviews: Record<string, WeeklyReviewSnapshot>;
  reviewError: GatewayError | null;
  busy: WorkspaceBusyState;
};

export type WorkspaceSessionOptions = {
  storage?: SessionIndexStorage | null;
  urlSync?: SessionUrlSync | null;
  timeZone?: string;
  now?: () => Date;
  createIdempotencyKey?: () => string;
  pollDelayMs?: number;
};

const STORAGE_DRAFT_KEY = 'buildyourself.v2.activeDraftId';
const STORAGE_MISC_KEY = 'buildyourself.v2.recentMiscIds';
const MAX_STORED_MISC_IDS = 12;

function toGatewayError(error: unknown, fallback = '操作失败，请稍后重试。'): GatewayError {
  if (isGatewayError(error)) return error;
  return new GatewayError('network', error instanceof Error && error.message ? error.message : fallback);
}

function defaultIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Deep framework-agnostic session controller that owns all v0.2 async protocol flows:
 * boot recovery, revision conflict (409) reload, partial goal-confirm recovery,
 * feedback idempotency keys, and cross-view snapshot invalidation.
 */
export class WorkspaceSession {
  private readonly gateway: V2Gateway;
  private readonly storage: SessionIndexStorage | null;
  private readonly urlSync: SessionUrlSync | null;
  private readonly createIdempotencyKey: () => string;
  private readonly pollDelayMs: number;
  private readonly listeners = new Set<() => void>();

  private disposed = false;
  private pendingFeedbackAttempt: { fingerprint: string; key: string } | null = null;
  private snapshot: WorkspaceSnapshot;

  constructor(gateway: V2Gateway, options: WorkspaceSessionOptions = {}) {
    this.gateway = gateway;
    this.storage = options.storage ?? null;
    this.urlSync = options.urlSync ?? null;
    this.createIdempotencyKey = options.createIdempotencyKey ?? defaultIdempotencyKey;
    this.pollDelayMs = options.pollDelayMs ?? 1200;

    const timeZone = options.timeZone ?? resolveUserTimeZone();
    const today = todayInTimeZone(timeZone, options.now?.() ?? new Date());
    const currentWeekStart = weekStartForDate(today);

    this.snapshot = {
      timeZone,
      today,
      currentWeekStart,
      navigation: createInitialNavigation(),
      booting: false,
      globalError: null,
      goals: [],
      goalDetails: {},
      attributeContributions: {},
      weeklyPlans: {},
      weeklyPlanReplies: {},
      weeklyPlanError: null,
      calendarMonths: {},
      calendarDays: {},
      actionDetails: {},
      activeDraft: null,
      draftReply: null,
      pendingDraftMessage: null,
      streamingDraftReply: '',
      draftError: null,
      draftConflictNotice: null,
      goalConfirmRecovery: null,
      feedbackResult: null,
      feedbackError: null,
      recentMiscIds: this.readStoredMiscIds(),
      feedbackRecords: {},
      weeklyReviews: {},
      reviewError: null,
      busy: {
        draft: false,
        confirmGoal: false,
        weeklyPlan: false,
        feedback: false,
        review: false,
      },
    };
  }

  getSnapshot = (): WorkspaceSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  private get navDefaults(): NavigationDefaults {
    return {
      today: this.snapshot.today,
      currentWeekStart: this.snapshot.currentWeekStart,
    };
  }

  private update(patch: Partial<WorkspaceSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private updateBusy(patch: Partial<WorkspaceBusyState>): void {
    this.update({ busy: { ...this.snapshot.busy, ...patch } });
  }

  private applyNavigation(action: NavigationAction): void {
    const nextNav = reduceNavigation(this.snapshot.navigation, action, this.navDefaults);
    this.update({ navigation: nextNav });
    if (this.urlSync) {
      this.urlSync.writeSearch(encodeNavigationToSearch(nextNav));
    }
  }

  private readStoredDraftId(): string | null {
    try {
      const value = this.storage?.getItem(STORAGE_DRAFT_KEY);
      return value && value.trim() ? value.trim() : null;
    } catch {
      return null;
    }
  }

  private writeStoredDraftId(draftId: string | null): void {
    try {
      if (!this.storage) return;
      if (draftId) this.storage.setItem(STORAGE_DRAFT_KEY, draftId);
      else this.storage.removeItem(STORAGE_DRAFT_KEY);
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }

  private readStoredMiscIds(): string[] {
    try {
      const raw = this.storage?.getItem(STORAGE_MISC_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  private writeStoredMiscIds(ids: string[]): void {
    try {
      this.storage?.setItem(STORAGE_MISC_KEY, JSON.stringify(ids.slice(0, MAX_STORED_MISC_IDS)));
    } catch {
      // Ignore storage errors.
    }
  }

  /** Restore navigation from URL/storage and fetch authoritative v0.2 state from backend. */
  async bootstrap(initialSearch?: string): Promise<void> {
    const search = initialSearch ?? this.urlSync?.readSearch() ?? '';
    const restoredNav = decodeNavigationFromSearch(search, this.navDefaults);
    this.update({ booting: true, globalError: null, navigation: restoredNav });

    const { today, currentWeekStart, timeZone } = this.snapshot;
    const urlDraftId = restoredNav.overlay.kind === 'goal-draft' ? restoredNav.overlay.draftId : null;
    const draftIdToRestore = urlDraftId ?? this.readStoredDraftId();
    const urlFeedbackId = restoredNav.overlay.kind === 'misc-detail' ? restoredNav.overlay.feedbackId : null;
    const miscIds = urlFeedbackId && !this.snapshot.recentMiscIds.includes(urlFeedbackId)
      ? [urlFeedbackId, ...this.snapshot.recentMiscIds]
      : [...this.snapshot.recentMiscIds];

    try {
      const baseTasks: Array<Promise<void>> = [
        this.loadGoals(),
        this.loadWeeklyPlan(currentWeekStart),
        this.loadCalendarMonth(monthOfDate(today)),
        this.loadCalendarDay(today),
        this.loadRouteResources(restoredNav.route),
      ];

      if (draftIdToRestore) {
        baseTasks.push(this.restoreGoalDraft(draftIdToRestore));
      }
      for (const feedbackId of miscIds.slice(0, 6)) {
        baseTasks.push(this.loadFeedbackRecord(feedbackId));
      }
      void timeZone;

      await Promise.allSettled(baseTasks);
    } finally {
      if (!this.disposed) {
        this.update({ booting: false });
      }
    }
  }

  private async loadRouteResources(route: Route): Promise<void> {
    switch (route.view) {
      case 'goal':
        await this.loadGoalDetail(route.goalId);
        break;
      case 'attribute':
        await Promise.allSettled([
          this.loadGoalDetail(route.goalId),
          this.loadAttributeContributions(route.goalId, route.attributeId),
        ]);
        break;
      case 'action':
        await this.loadActionDetail(route.actionId);
        break;
      case 'weekly-plan':
        await Promise.allSettled([
          this.loadWeeklyPlan(route.weekStart),
          this.loadWeeklyReview(route.weekStart),
        ]);
        break;
      case 'calendar':
        await Promise.allSettled([
          this.loadCalendarMonth(route.month),
          this.loadCalendarDay(route.date),
        ]);
        break;
      case 'review':
        await this.loadWeeklyReview(route.weekStart);
        break;
      case 'today':
      case 'goals':
        break;
    }
  }

  /** Navigate to a route and eagerly load its authoritative data. */
  async navigate(route: Route): Promise<void> {
    this.applyNavigation({ type: 'navigate', route });
    await this.loadRouteResources(route);
  }

  async goBack(): Promise<void> {
    this.applyNavigation({ type: 'back' });
    await this.loadRouteResources(this.snapshot.navigation.route);
  }

  openGoalDraftDrawer(draftId?: string | null): void {
    const resolved = draftId !== undefined ? draftId : this.snapshot.activeDraft?.draft.id ?? null;
    this.update({ draftError: null, draftConflictNotice: null });
    this.applyNavigation({ type: 'open-goal-draft', draftId: resolved });
  }

  startNewGoalDraft(): void {
    this.writeStoredDraftId(null);
    this.update({
      activeDraft: null,
      draftReply: null,
      draftError: null,
      draftConflictNotice: null,
      goalConfirmRecovery: null,
    });
    this.applyNavigation({ type: 'open-goal-draft', draftId: null });
  }

  async clearActiveGoalDraft(): Promise<void> {
    const current = this.snapshot.activeDraft;
    if (!current) return;

    this.updateBusy({ draft: true });
    this.update({ draftError: null, draftConflictNotice: null });

    try {
      await this.gateway.deleteGoalDraft(current.draft.id);
      this.writeStoredDraftId(null);
      this.update({
        activeDraft: null,
        draftReply: null,
        draftError: null,
        pendingDraftMessage: null,
        streamingDraftReply: '',
        goalConfirmRecovery: null,
      });
      this.applyNavigation({ type: 'set-goal-draft-id', draftId: null });
    } catch (error) {
      this.update({ draftError: toGatewayError(error, '无法清除目标草稿。') });
    } finally {
      this.updateBusy({ draft: false });
    }
  }

  openFeedbackModal(options: { actionId?: string | null; actionTitle?: string | null; defaultDate?: string } = {}): void {
    this.pendingFeedbackAttempt = null;
    this.update({ feedbackError: null, feedbackResult: null });
    this.applyNavigation({
      type: 'open-feedback',
      actionId: options.actionId ?? null,
      actionTitle: options.actionTitle ?? null,
      defaultDate: options.defaultDate ?? this.snapshot.today,
    });
  }

  async openMiscDetail(feedbackId: string): Promise<void> {
    this.applyNavigation({ type: 'open-misc-detail', feedbackId });
    await this.loadFeedbackRecord(feedbackId);
  }

  closeOverlay(): void {
    this.applyNavigation({ type: 'close-overlay' });
  }

  async loadGoals(): Promise<void> {
    try {
      const goals = await this.gateway.listGoals();
      const goalDetails = { ...this.snapshot.goalDetails };
      for (const goal of goals) {
        goalDetails[goal.id] = goal;
      }
      this.update({ goals, goalDetails, globalError: null });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取长期目标列表。') });
    }
  }

  async loadGoalDetail(goalId: string): Promise<void> {
    try {
      const goal = await this.gateway.getGoal(goalId);
      this.update({
        goalDetails: { ...this.snapshot.goalDetails, [goalId]: goal },
        globalError: null,
      });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取长期目标详情。') });
    }
  }

  async loadAttributeContributions(goalId: string, attributeId: string): Promise<void> {
    try {
      const records = await this.gateway.listAttributeContributions(goalId, attributeId);
      this.update({
        attributeContributions: {
          ...this.snapshot.attributeContributions,
          [`${goalId}:${attributeId}`]: records,
        },
        globalError: null,
      });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取属性贡献记录。') });
    }
  }

  async loadWeeklyPlan(weekStart: string): Promise<void> {
    try {
      const bundle = await this.gateway.getWeeklyPlan(weekStart);
      this.update({
        weeklyPlans: { ...this.snapshot.weeklyPlans, [weekStart]: bundle },
        weeklyPlanError: null,
      });
    } catch (error) {
      this.update({ weeklyPlanError: toGatewayError(error, '无法读取每周规划。') });
    }
  }

  async loadCalendarMonth(month: string): Promise<void> {
    try {
      const data = await this.gateway.getCalendarMonth(month, this.snapshot.timeZone);
      this.update({
        calendarMonths: { ...this.snapshot.calendarMonths, [month]: data },
      });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取月度行动标记。') });
    }
  }

  async loadCalendarDay(date: string): Promise<void> {
    try {
      const data = await this.gateway.getCalendarDay(date, this.snapshot.timeZone);
      this.update({
        calendarDays: { ...this.snapshot.calendarDays, [date]: data },
      });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取单日行动安排。') });
    }
  }

  async loadActionDetail(actionId: string): Promise<void> {
    try {
      const detail = await this.gateway.getAction(actionId);
      this.update({
        actionDetails: { ...this.snapshot.actionDetails, [actionId]: detail },
        globalError: null,
      });
    } catch (error) {
      this.update({ globalError: toGatewayError(error, '无法读取行动详情。') });
    }
  }

  private async loadFeedbackRecord(feedbackId: string): Promise<void> {
    try {
      const record = await this.gateway.getActionFeedback(feedbackId);
      this.update({
        feedbackRecords: { ...this.snapshot.feedbackRecords, [feedbackId]: record },
      });
    } catch {
      // Stale cached feedback IDs do not block bootstrap.
    }
  }

  private async restoreGoalDraft(draftId: string): Promise<void> {
    try {
      const snapshot = await this.gateway.getGoalDraft(draftId);
      if (snapshot.draft.state === 'draft') {
        this.update({ activeDraft: snapshot, draftError: null });
      } else {
        this.writeStoredDraftId(null);
      }
    } catch {
      this.writeStoredDraftId(null);
    }
  }

  /** Create a new goal draft or send a clarifying message with 409 conflict auto-recovery. */
  async submitGoalDraftInput(message: string): Promise<void> {
    const trimmed = message.trim();
    if (!trimmed) return;

    this.updateBusy({ draft: true });
    this.update({ draftError: null, draftConflictNotice: null, pendingDraftMessage: trimmed, streamingDraftReply: '' });

    try {
      const current = this.snapshot.activeDraft;
      const result = current && current.draft.state === 'draft'
        ? await this.gateway.sendGoalDraftMessage(current.draft.id, trimmed, current.draft.revision, reply => this.update({ streamingDraftReply: reply }))
        : await this.gateway.createGoalDraft(trimmed, reply => this.update({ streamingDraftReply: reply }));

      this.writeStoredDraftId(result.draft.id);
      this.update({
        activeDraft: { draft: result.draft, validation: result.validation },
        draftReply: result.reply,
        goalConfirmRecovery: null,
      });
      this.applyNavigation({ type: 'set-goal-draft-id', draftId: result.draft.id });
    } catch (error) {
      const gwError = toGatewayError(error, '无法处理目标草稿对话。');
      if (gwError.kind === 'conflict' && this.snapshot.activeDraft) {
        await this.recoverGoalDraftConflict(this.snapshot.activeDraft.draft.id, gwError.message);
      } else {
        this.update({ draftError: gwError });
      }
    } finally {
      this.update({ pendingDraftMessage: null, streamingDraftReply: '' });
      this.updateBusy({ draft: false });
    }
  }

  private async recoverGoalDraftConflict(draftId: string, reason: string): Promise<void> {
    try {
      const fresh = await this.gateway.getGoalDraft(draftId);
      this.update({
        activeDraft: fresh,
        draftConflictNotice: `${reason} 已自动拉取最新版本（v${fresh.draft.revision}），请核对后再提交。`,
        draftError: null,
      });
    } catch (reloadError) {
      this.update({ draftError: toGatewayError(reloadError, reason) });
    }
  }

  /** Confirm the active goal draft; handles 409 conflict, 422 issues, and partial plan failure. */
  async confirmActiveGoalDraft(): Promise<void> {
    const current = this.snapshot.activeDraft;
    if (!current) return;

    this.updateBusy({ confirmGoal: true });
    this.update({ draftError: null, draftConflictNotice: null });

    try {
      const result = await this.gateway.confirmGoalDraft(current.draft.id, current.draft.revision);
      await this.loadGoals();
      await this.loadWeeklyPlan(result.weekStart);

      const gen = result.weeklyPlanGeneration;
      if (gen.status === 'ready') {
        this.writeStoredDraftId(null);
        this.update({
          activeDraft: null,
          draftReply: null,
          goalConfirmRecovery: null,
        });
        await this.navigate({ view: 'weekly-plan', weekStart: result.weekStart });
        return;
      }

      // Partial success: Goal enabled, weekly plan still generating or failed.
      this.writeStoredDraftId(null);
      this.update({
        activeDraft: null,
        goalConfirmRecovery: {
          goalId: result.goalId,
          weekStart: result.weekStart,
          generation: gen,
        },
      });
      if (gen.status === 'generating') {
        void this.pollGoalWeeklyPlanGeneration(result.goalId, result.weekStart);
      }
    } catch (error) {
      const gwError = toGatewayError(error, '无法确认启用目标。');
      if (gwError.kind === 'conflict') {
        await this.recoverGoalDraftConflict(current.draft.id, gwError.message);
      } else {
        this.update({ draftError: gwError });
      }
    } finally {
      this.updateBusy({ confirmGoal: false });
    }
  }

  private async pollGoalWeeklyPlanGeneration(goalId: string, weekStart: string): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (this.disposed) return;
      await new Promise(resolve => setTimeout(resolve, this.pollDelayMs));
      if (this.disposed) return;

      try {
        const bundle = await this.gateway.getGoalWeeklyPlans(goalId, weekStart);
        const recovery = this.snapshot.goalConfirmRecovery;
        if (!recovery || recovery.goalId !== goalId) return;

        if (bundle.generation.status === 'ready') {
          await this.loadWeeklyPlan(weekStart);
          this.update({ goalConfirmRecovery: null });
          return;
        }
        this.update({
          goalConfirmRecovery: { goalId, weekStart, generation: bundle.generation },
        });
        if (bundle.generation.status === 'failed') return;
      } catch {
        return;
      }
    }
  }

  /** Retry first-week plan generation for an already-enabled Goal after partial failure. */
  async retryGoalWeeklyPlan(goalId: string, weekStart: string): Promise<void> {
    this.updateBusy({ confirmGoal: true });
    this.update({ draftError: null });
    try {
      await this.gateway.retryGoalWeeklyPlan(goalId, weekStart);
      await this.loadWeeklyPlan(weekStart);
      this.update({ goalConfirmRecovery: null });
      await this.navigate({ view: 'weekly-plan', weekStart });
    } catch (error) {
      this.update({ draftError: toGatewayError(error, '重试生成首周规划失败。') });
    } finally {
      this.updateBusy({ confirmGoal: false });
    }
  }

  /** Adjust a weekly plan draft in natural language, recovering automatically on 409 conflicts. */
  async sendWeeklyPlanMessage(weekStart: string, message: string, baseRevision?: number): Promise<void> {
    const trimmed = message.trim();
    const bundle = this.snapshot.weeklyPlans[weekStart];
    const currentRevision = bundle?.plan?.revision;
    if (!trimmed || currentRevision === undefined) return;

    this.updateBusy({ weeklyPlan: true });
    this.update({ weeklyPlanError: null });

    try {
      let targetRevision = currentRevision;
      if (baseRevision !== undefined && baseRevision !== currentRevision) {
        const restored = await this.gateway.restoreWeeklyPlanDraft(weekStart, baseRevision);
        targetRevision = restored.draft?.revision ?? restored.plan?.revision ?? currentRevision;
      }
      const result = await this.gateway.sendWeeklyPlanMessage(weekStart, trimmed, targetRevision);
      await this.loadWeeklyPlan(weekStart);
      this.update({
        weeklyPlanReplies: { ...this.snapshot.weeklyPlanReplies, [weekStart]: result.reply },
      });
    } catch (error) {
      const gwError = toGatewayError(error, '无法修改每周规划草稿。');
      if (gwError.kind === 'conflict') {
        await this.loadWeeklyPlan(weekStart);
        this.update({
          weeklyPlanError: new GatewayError('conflict', `${gwError.message} 已为你刷新最新规划版本。`, {
            status: 409,
          }),
        });
      } else {
        this.update({ weeklyPlanError: gwError });
      }
    } finally {
      this.updateBusy({ weeklyPlan: false });
    }
  }

  /** Confirm a weekly plan draft and synchronize calendar & today views. */
  async confirmWeeklyPlan(weekStart: string, baseRevision?: number): Promise<void> {
    const bundle = this.snapshot.weeklyPlans[weekStart];
    const currentRevision = bundle?.draft?.revision;
    if (currentRevision === undefined) return;

    this.updateBusy({ weeklyPlan: true });
    this.update({ weeklyPlanError: null });

    try {
      let revision = currentRevision;
      if (baseRevision !== undefined && baseRevision !== currentRevision) {
        const restored = await this.gateway.restoreWeeklyPlanDraft(weekStart, baseRevision);
        revision = restored.draft?.revision ?? currentRevision;
      }
      const updated = await this.gateway.confirmWeeklyPlan(weekStart, revision);
      this.update({
        weeklyPlans: { ...this.snapshot.weeklyPlans, [weekStart]: updated },
      });

      const affectedMonths = new Set<string>([monthOfDate(this.snapshot.today), monthOfDate(weekStart)]);
      for (const action of updated.activePlan?.actions ?? []) {
        affectedMonths.add(monthOfDate(action.scheduledDate));
      }
      await Promise.allSettled([
        this.loadCalendarDay(this.snapshot.today),
        ...[...affectedMonths].map(month => this.loadCalendarMonth(month)),
      ]);
    } catch (error) {
      const gwError = toGatewayError(error, '无法确认每周规划。');
      if (gwError.kind === 'conflict') {
        await this.loadWeeklyPlan(weekStart);
        this.update({
          weeklyPlanError: new GatewayError('conflict', `${gwError.message} 已刷新最新版本，请再次确认。`, {
            status: 409,
          }),
        });
      } else {
        this.update({ weeklyPlanError: gwError });
      }
    } finally {
      this.updateBusy({ weeklyPlan: false });
    }
  }

  /** Submit natural-language action feedback with stable idempotencyKey across retries. */
  async submitActionFeedback(input: Omit<SubmitActionFeedbackInput, 'idempotencyKey'>): Promise<ActionFeedback | null> {
    const trimmed = input.message.trim();
    if (!trimmed) return null;

    const fingerprint = JSON.stringify({
      message: trimmed,
      actionId: input.actionId ?? null,
      performedOn: input.performedOn ?? null,
    });
    const idempotencyKey = this.pendingFeedbackAttempt?.fingerprint === fingerprint
      ? this.pendingFeedbackAttempt.key
      : this.createIdempotencyKey();
    this.pendingFeedbackAttempt = { fingerprint, key: idempotencyKey };

    this.updateBusy({ feedback: true });
    this.update({ feedbackError: null });

    try {
      const feedback = await this.gateway.submitActionFeedback({
        message: trimmed,
        idempotencyKey,
        actionId: input.actionId ?? null,
        performedOn: input.performedOn ?? null,
      });
      this.pendingFeedbackAttempt = null;

      let nextMiscIds = this.snapshot.recentMiscIds;
      if (feedback.kind === 'misc') {
        nextMiscIds = [feedback.id, ...nextMiscIds.filter(id => id !== feedback.id)].slice(0, MAX_STORED_MISC_IDS);
        this.writeStoredMiscIds(nextMiscIds);
      }

      this.update({
        feedbackResult: feedback,
        feedbackRecords: { ...this.snapshot.feedbackRecords, [feedback.id]: feedback },
        recentMiscIds: nextMiscIds,
      });

      const refreshDate = feedback.performedOn ?? this.snapshot.today;
      const refreshTasks: Array<Promise<void>> = [
        this.loadGoals(),
        this.loadCalendarDay(this.snapshot.today),
        this.loadCalendarMonth(monthOfDate(this.snapshot.today)),
      ];
      if (refreshDate !== this.snapshot.today) {
        refreshTasks.push(this.loadCalendarDay(refreshDate), this.loadCalendarMonth(monthOfDate(refreshDate)));
      }
      if (feedback.actionId) {
        refreshTasks.push(this.loadActionDetail(feedback.actionId));
      }
      for (const delta of feedback.contributions) {
        const key = `${delta.goalId}:${delta.attributeId}`;
        if (this.snapshot.attributeContributions[key]) {
          refreshTasks.push(this.loadAttributeContributions(delta.goalId, delta.attributeId));
        }
      }
      await Promise.allSettled(refreshTasks);
      return feedback;
    } catch (error) {
      this.update({ feedbackError: toGatewayError(error, '提交反馈失败，可以保持内容直接重试。') });
      return null;
    } finally {
      this.updateBusy({ feedback: false });
    }
  }

  async loadWeeklyReview(weekStart: string): Promise<void> {
    this.update({ reviewError: null });
    try {
      const snapshot = await this.gateway.getWeeklyReview(weekStart);
      this.cacheReviewSnapshot(snapshot);
    } catch (error) {
      const gwError = toGatewayError(error, '无法读取周复盘。');
      if (gwError.kind === 'not_found') {
        // Not generated yet; UI offers the "生成本周总结" button without treating 404 as fatal.
        this.update({ reviewError: null });
      } else {
        this.update({ reviewError: gwError });
      }
    }
  }

  async createWeeklyReview(weekStart: string): Promise<void> {
    this.updateBusy({ review: true });
    this.update({ reviewError: null });
    try {
      const snapshot = await this.gateway.createWeeklyReview(weekStart);
      this.cacheReviewSnapshot(snapshot);
    } catch (error) {
      this.update({ reviewError: toGatewayError(error, '无法生成周复盘总结。') });
    } finally {
      this.updateBusy({ review: false });
    }
  }

  async submitWeeklyReviewFeedback(weekStart: string, input: WeeklyReviewFeedbackInput): Promise<void> {
    this.updateBusy({ review: true });
    this.update({ reviewError: null });
    try {
      const snapshot = await this.gateway.submitWeeklyReviewFeedback(weekStart, input);
      this.cacheReviewSnapshot(snapshot);
    } catch (error) {
      this.update({ reviewError: toGatewayError(error, '无法提交周复盘意见。') });
    } finally {
      this.updateBusy({ review: false });
    }
  }

  private cacheReviewSnapshot(snapshot: WeeklyReviewSnapshot): void {
    const nextPlans = snapshot.nextWeekPlan
      ? { ...this.snapshot.weeklyPlans, [snapshot.review.nextWeekStart]: snapshot.nextWeekPlan }
      : this.snapshot.weeklyPlans;

    this.update({
      weeklyReviews: { ...this.snapshot.weeklyReviews, [snapshot.review.weekStart]: snapshot },
      weeklyPlans: nextPlans,
    });
  }
}
