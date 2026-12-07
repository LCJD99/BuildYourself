'use client';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

import { useEffect, useState, type FormEvent } from 'react';
import { addCalendarDays, formatWeekRangeCn, shiftWeekStart } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import type { ActionGoalSummary, WeeklyPlan, WeeklyPlanAction, WeeklyReview } from '../gateway/types';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Banner, BannerTitle, BannerDescription } from '@/components/ui/banner';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { cn } from '@/lib/utils';
import { ErrorBanner, generationStatusLabel, generationStatusVariant } from './shared';
import { WeeklyReviewDialog } from './WeeklyReviewDialog';
import { ArrowRight, CalendarCheck2, ChevronDown, ChevronLeft, ChevronRight, Redo2, Sparkles, Undo2, X } from 'lucide-react';

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** Static class pairs so Tailwind can see every goal accent color. */
const GOAL_ACCENTS = [
  { block: 'bg-ctp-mauve/8 hover:bg-ctp-mauve/12', dot: 'bg-ctp-mauve' },
  { block: 'bg-ctp-blue/8 hover:bg-ctp-blue/12', dot: 'bg-ctp-blue' },
  { block: 'bg-ctp-teal/8 hover:bg-ctp-teal/12', dot: 'bg-ctp-teal' },
  { block: 'bg-ctp-peach/8 hover:bg-ctp-peach/12', dot: 'bg-ctp-peach' },
  { block: 'bg-ctp-green/8 hover:bg-ctp-green/12', dot: 'bg-ctp-green' },
  { block: 'bg-ctp-red/8 hover:bg-ctp-red/12', dot: 'bg-ctp-red' },
];
const NEUTRAL_ACCENT = { block: 'bg-ctp-mantle hover:bg-ctp-crust', dot: 'bg-ctp-surface2' };
type GoalAccent = (typeof GOAL_ACCENTS)[number];

function collectGoals(actions: WeeklyPlanAction[]): ActionGoalSummary[] {
  const seen = new Map<string, ActionGoalSummary>();
  for (const action of actions) for (const goal of action.goals) if (!seen.has(goal.id)) seen.set(goal.id, goal);
  return [...seen.values()];
}

function dayOfMonth(date: string): number {
  return Number(date.slice(8, 10));
}

function monthOf(date: string): number {
  return Number(date.slice(5, 7));
}

export function WeeklyPlanView({
  weekStart,
  session,
  snapshot,
}: {
  weekStart: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [message, setMessage] = useState('');
  const [draggedAction, setDraggedAction] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'draft' | 'active'>('draft');
  const [selectedDraftRevision, setSelectedDraftRevision] = useState<number | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reviewWeek, setReviewWeek] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewResultOnly, setReviewResultOnly] = useState(false);

  const bundle = snapshot.weeklyPlans[weekStart];
  const draft = bundle?.draft ?? null;
  const activePlan = bundle?.activePlan ?? null;
  const generation = bundle?.generation;
  const sortedVersions = [...(bundle?.versions ?? [])].sort((a, b) => a.revision - b.revision);
  const shownDraft = (selectedDraftRevision !== null
    ? sortedVersions.find(item => item.revision === selectedDraftRevision)
    : null) ?? draft;
  const draftVersionIndex = shownDraft
    ? sortedVersions.findIndex(item => item.revision === shownDraft.revision)
    : -1;
  const inDraftView = Boolean(draft) && (viewMode === 'draft' || !activePlan);
  const canUndo = inDraftView && draftVersionIndex > 0;
  const canRedo = inDraftView && draftVersionIndex >= 0 && draftVersionIndex < sortedVersions.length - 1;
  const shownPlan = viewMode === 'active' && activePlan ? activePlan : (shownDraft ?? activePlan);
  const reply = viewMode === 'active' && activePlan
    ? activePlan.reply
    : shownDraft && draft && shownDraft.revision !== draft.revision
      ? shownDraft.reply
      : snapshot.weeklyPlanReplies[weekStart] ?? shownPlan?.reply ?? null;
  const isBusy = snapshot.busy.weeklyPlan;
  const canDrag = Boolean(shownPlan) && !isBusy && shownPlan === (shownDraft ?? activePlan);

  useEffect(() => {
    setSelectedDraftRevision(null);
  }, [weekStart, draft?.revision]);
  const days = Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index));
  const goals = collectGoals(shownPlan?.actions ?? []);
  const accentByGoal = new Map(goals.map((goal, index) => [goal.id, GOAL_ACCENTS[index % GOAL_ACCENTS.length]]));
  const review = snapshot.weeklyReviews[weekStart]?.review ?? null;
  const isCurrentWeek = weekStart === snapshot.currentWeekStart;
  const weekEnd = days[6];
  const rangeTitle = monthOf(weekStart) === monthOf(weekEnd)
    ? `${monthOf(weekStart)} 月 ${dayOfMonth(weekStart)} – ${dayOfMonth(weekEnd)} 日`
    : `${monthOf(weekStart)} 月 ${dayOfMonth(weekStart)} 日 – ${monthOf(weekEnd)} 月 ${dayOfMonth(weekEnd)} 日`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    await session.sendWeeklyPlanMessage(weekStart, trimmed, inDraftView ? shownDraft?.revision : undefined);
    setMessage('');
    setAdjustOpen(false);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!isBusy && message.trim()) event.currentTarget.form?.requestSubmit();
  }

  function openReview(resultOnly: boolean) {
    setReviewWeek(weekStart);
    setReviewOpen(true);
    setReviewResultOnly(resultOnly);
    void session.loadWeeklyReview(weekStart);
  }

  function moveDraggedActionTo(day: string) {
    const action = shownPlan?.actions.find(item => item.actionId === draggedAction);
    setDraggedAction(null);
    setDropTarget(null);
    if (!action || action.scheduledDate === day || isBusy) return;
    void session.sendWeeklyPlanMessage(
      weekStart,
      `请将行动 ID ${action.actionId} 的日期调整为 ${day}，其他行动保持不变。`,
      inDraftView ? shownDraft?.revision : undefined,
    );
  }

  const navigateWeek = (target: string) => void session.navigate({ view: 'weekly-plan', weekStart: target });

  return (
    <>
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <span className="block text-sm font-medium text-ctp-subtext0">每周规划</span>
          <h1>{rangeTitle}</h1>
          <p className="text-sm text-ctp-subtext1">拖动行动到其他日期，或在下方用自然语言调整；确认后生效。</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="上一周" onClick={() => navigateWeek(shiftWeekStart(weekStart, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" aria-label="回到本周" disabled={isCurrentWeek} onClick={() => navigateWeek(snapshot.currentWeekStart)}>
            本周
          </Button>
          <Button variant="ghost" size="icon" aria-label="下一周" onClick={() => navigateWeek(shiftWeekStart(weekStart, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </header>

      <ErrorBanner error={snapshot.weeklyPlanError} />

      {snapshot.goalConfirmRecovery && snapshot.goalConfirmRecovery.weekStart === weekStart && (
        <Banner dismissible={false} className="rounded-lg border bg-muted p-4 text-sm">
          <BannerTitle>长期目标已启用，首周规划状态：</BannerTitle>
          <Status variant={generationStatusVariant(snapshot.goalConfirmRecovery.generation.status)}><StatusIndicator /><StatusLabel>{generationStatusLabel(snapshot.goalConfirmRecovery.generation.status)}</StatusLabel></Status>
          {snapshot.goalConfirmRecovery.generation.error && <BannerDescription>{snapshot.goalConfirmRecovery.generation.error}</BannerDescription>}
          {snapshot.goalConfirmRecovery.generation.status === 'failed' && (
            <Button
              type="button"
              disabled={snapshot.busy.confirmGoal}
              onClick={() =>
                void session.retryGoalWeeklyPlan(
                  snapshot.goalConfirmRecovery!.goalId,
                  snapshot.goalConfirmRecovery!.weekStart,
                )
              }
            >
              {snapshot.busy.confirmGoal ? '重试生成中…' : '沿用已启用目标重试生成'}
            </Button>
          )}
        </Banner>
      )}

      <section className="rounded-xl border bg-card text-card-foreground">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            {draft && activePlan ? (
              <Tabs value={viewMode} onValueChange={value => setViewMode(value as 'draft' | 'active')}>
                <TabsList aria-label="规划版本切换">
                  <TabsTrigger value="draft">待确认草稿</TabsTrigger>
                  <TabsTrigger value="active">当前生效</TabsTrigger>
                </TabsList>
              </Tabs>
            ) : (
              <PlanStatusLabel plan={shownPlan} />
            )}
            {inDraftView && draft && (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="回退版本"
                  title="回退到上一版"
                  disabled={isBusy || !canUndo}
                  onClick={() => setSelectedDraftRevision(sortedVersions[draftVersionIndex - 1].revision)}
                >
                  <Undo2 />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="反回退版本"
                  title="前进到下一版"
                  disabled={isBusy || !canRedo}
                  onClick={() => setSelectedDraftRevision(sortedVersions[draftVersionIndex + 1].revision)}
                >
                  <Redo2 />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  aria-label="确认并生效"
                  title={`确认并生效 v${shownDraft?.revision ?? draft.revision}`}
                  disabled={isBusy}
                  onClick={() => void session.confirmWeeklyPlan(weekStart, shownDraft?.revision)}
                >
                  {isBusy ? '确认中…' : '确定'}
                </Button>
              </div>
            )}
            {generation && (!shownPlan || generation.status !== 'not_started') && generation.status !== 'ready' && (
              <Status variant={generationStatusVariant(generation.status)}><StatusIndicator /><StatusLabel>{generationStatusLabel(generation.status)}</StatusLabel></Status>
            )}
          </div>
          {goals.length > 0 && (
            <GoalLegend goals={goals} accentByGoal={accentByGoal} onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })} />
          )}
        </div>

        {reply && (
          <p className="mx-5 mt-4 border-l-2 border-ctp-mauve/40 pl-3 text-sm leading-6 text-ctp-subtext1">
            <span className="mr-2 font-medium text-foreground">规划说明</span>{reply}
          </p>
        )}

        <div className="p-5">
          {!shownPlan ? (
            <div className="rounded-lg border border-dashed px-5 py-10 text-center">
              <p className="text-sm font-medium">该周暂无已生成的规划</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ctp-subtext1">确认新长期目标或完成上周周复盘后，系统会自动生成本周或下周的规划草稿。</p>
            </div>
          ) : (
            <div className="grid overflow-hidden rounded-lg border">
              {days.map((day, index) => (
                <DayColumn
                  key={day}
                  day={day}
                  index={index}
                  isToday={day === snapshot.today}
                  isPast={day < snapshot.today}
                  isDropTarget={dropTarget === day}
                  plan={shownPlan}
                  actions={shownPlan.actions.filter(action => action.scheduledDate === day)}
                  accentByGoal={accentByGoal}
                  canDrag={canDrag}
                  onDragStartAction={setDraggedAction}
                  onDragEndAction={() => { setDraggedAction(null); setDropTarget(null); }}
                  onDragOver={event => {
                    if (!draggedAction || isBusy) return;
                    event.preventDefault();
                    if (dropTarget !== day) setDropTarget(day);
                  }}
                  onDrop={event => { event.preventDefault(); moveDraggedActionTo(day); }}
                  onOpenAction={actionId => void session.navigate({ view: 'action', actionId })}
                />
              ))}
            </div>
          )}

          <ReviewStrip
            weekStart={weekStart}
            review={review}
            onOpen={openReview}
            onOpenNextWeek={target => navigateWeek(target)}
          />
        </div>
      </section>

      {shownPlan && (
        <>
          {adjustOpen && (
            <form
              className="fixed right-6 bottom-21 z-40 w-[min(calc(100vw-3rem),24rem)] rounded-xl border bg-card p-4 text-card-foreground shadow-xl"
              onSubmit={event => void handleSubmit(event)}
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <label htmlFor="weekly-plan-adjust" className="text-sm font-medium">调整这一版规划</label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="关闭调整面板"
                  onClick={() => setAdjustOpen(false)}
                >
                  <X />
                </Button>
              </div>
              <Textarea
                id="weekly-plan-adjust"
                rows={4}
                autoFocus
                value={message}
                disabled={isBusy}
                onChange={event => setMessage(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="例如：把英文介绍练习挪到周三；周六不要安排高强度训练。"
                className="w-full resize-none"
              />
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-xs text-ctp-subtext0">Enter 提交，Shift + Enter 换行</span>
                <Button type="submit" size="sm" disabled={isBusy || !message.trim()}>
                  {isBusy ? '调整中…' : '提交调整'}
                </Button>
              </div>
            </form>
          )}
          <Button
            type="button"
            size="icon"
            aria-label={adjustOpen ? '收起规划调整' : '调整这一版规划'}
            aria-expanded={adjustOpen}
            title="调整这一版规划"
            className="fixed right-6 bottom-6 z-40 size-12 rounded-full shadow-lg transition-transform hover:scale-105 hover:shadow-xl"
            onClick={() => setAdjustOpen(open => !open)}
          >
            {adjustOpen ? <X className="size-5" /> : <Sparkles className="size-5" />}
          </Button>
        </>
      )}
      {reviewWeek && reviewOpen && <WeeklyReviewDialog weekStart={reviewWeek} session={session} snapshot={snapshot} resultOnly={reviewResultOnly} onContinue={() => setReviewResultOnly(false)} onClose={() => setReviewOpen(false)} />}
    </>
  );
}

function PlanStatusLabel({ plan }: { plan: WeeklyPlan | null }) {
  if (!plan) return <span className="text-sm font-medium text-ctp-subtext1">本周尚无规划</span>;
  const confirmed = plan.status === 'confirmed';
  return (
    <Status variant={confirmed ? 'success' : 'warning'}>
      <StatusIndicator />
      <StatusLabel>{confirmed ? '已生效' : '待确认草稿'}</StatusLabel>
    </Status>
  );
}

function GoalLegend({
  goals,
  accentByGoal,
  onSelectGoal,
}: {
  goals: ActionGoalSummary[];
  accentByGoal: Map<string, GoalAccent>;
  onSelectGoal: (goalId: string) => void;
}) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label="本周涉及的目标">
      {goals.map(goal => (
        <li key={goal.id}>
          <button
            type="button"
            className="flex items-center gap-2 text-ctp-subtext1 hover:text-foreground"
            title={goal.attributes.map(attr => attr.name).join(' · ')}
            onClick={() => onSelectGoal(goal.id)}
          >
            <span className={cn('size-2 rounded-full', (accentByGoal.get(goal.id) ?? NEUTRAL_ACCENT).dot)} />
            {goal.title}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DayColumn({
  day,
  index,
  isToday,
  isPast,
  isDropTarget,
  plan,
  actions,
  accentByGoal,
  canDrag,
  onDragStartAction,
  onDragEndAction,
  onDragOver,
  onDrop,
  onOpenAction,
}: {
  day: string;
  index: number;
  isToday: boolean;
  isPast: boolean;
  isDropTarget: boolean;
  plan: WeeklyPlan;
  actions: WeeklyPlanAction[];
  accentByGoal: Map<string, GoalAccent>;
  canDrag: boolean;
  onDragStartAction: (actionId: string) => void;
  onDragEndAction: () => void;
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void;
  onOpenAction: (actionId: string) => void;
}) {
  const isWeekend = index >= 5;
  return (
    <div
      className={cn(
        'flex min-w-0 gap-3 border-t p-3 transition-colors first:border-t-0',
        isWeekend && 'bg-ctp-mantle/40',
        isToday && 'bg-ctp-mauve/[0.03]',
        isDropTarget && 'bg-ctp-mauve/5 ring-2 ring-inset ring-ctp-mauve/30',
      )}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className={cn('flex w-14 shrink-0 flex-col items-center gap-1', isPast && 'opacity-55')}>
        <span className={cn('text-xs font-medium', isToday ? 'text-ctp-mauve' : 'text-ctp-subtext0')}>
          {WEEKDAY_LABELS[index]}
        </span>
        <span
          className={cn(
            'grid h-7 min-w-7 w-fit place-items-center rounded-full px-1 font-mono text-base leading-none tabular-nums',
            isToday ? 'bg-ctp-mauve text-white' : 'text-foreground',
          )}
          aria-label={`${monthOf(day)} 月 ${dayOfMonth(day)} 日`}
        >
          {dayOfMonth(day)}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {actions.map(action => (
          <ActionItem
            key={`${action.actionId}-${action.scheduledDate}`}
            action={action}
            accent={accentByGoal.get(action.goals[0]?.id ?? '') ?? NEUTRAL_ACCENT}
            confirmed={plan.status === 'confirmed'}
            draggable={canDrag}
            onDragStart={() => onDragStartAction(action.actionId)}
            onDragEnd={onDragEndAction}
            onOpen={() => onOpenAction(action.actionId)}
          />
        ))}
        {actions.length === 0 && <span className="py-1 text-xs text-ctp-overlay0">无安排</span>}
      </div>
    </div>
  );
}

function ActionItem({
  action,
  accent,
  confirmed,
  draggable,
  onDragStart,
  onDragEnd,
  onOpen,
}: {
  action: WeeklyPlanAction;
  accent: GoalAccent;
  confirmed: boolean;
  draggable: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onOpen: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      draggable={draggable}
      onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; onDragStart(); }}
      onDragEnd={onDragEnd}
      title={action.goals.map(goal => goal.title).join('、')}
      className={cn(
        'rounded-md px-2.5 py-2 transition-colors',
        accent.block,
        draggable && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <div className="flex items-start gap-1">
        {confirmed ? (
          <button type="button" className="min-w-0 flex-1 text-left text-[13px] leading-5 font-medium hover:text-ctp-mauve" onClick={onOpen}>
            {action.title}
          </button>
        ) : (
          <span className="min-w-0 flex-1 text-[13px] leading-5 font-medium">{action.title}</span>
        )}
        {action.description && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? '收起' : '展开'}${action.title}的说明`}
            className="-mr-1 mt-0.5 rounded p-0.5 text-ctp-subtext0 hover:bg-foreground/5 hover:text-foreground"
            onClick={() => setExpanded(value => !value)}
          >
            <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
          </button>
        )}
      </div>
      {expanded && <p className="mt-1.5 text-xs leading-5 text-ctp-subtext1">{action.description}</p>}
    </div>
  );
}

function ReviewStrip({
  weekStart,
  review,
  onOpen,
  onOpenNextWeek,
}: {
  weekStart: string;
  review: WeeklyReview | null;
  onOpen: (resultOnly: boolean) => void;
  onOpenNextWeek: (weekStart: string) => void;
}) {
  const done = review?.status === 'draft_generated';
  const statusLabel = review ? (done ? '复盘完成' : '待填写反馈') : '尚未复盘';

  return (
    <section className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-ctp-mantle/40 px-4 py-3" aria-label="周复盘">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ctp-blue/10 text-ctp-blue"><CalendarCheck2 className="size-4" /></span>
        <div className="min-w-0">
          <div className="text-sm font-medium">周复盘</div>
          <div className="flex items-center gap-1.5 text-xs text-ctp-subtext0">
            <span className={cn('size-1.5 rounded-full', review ? (done ? 'bg-ctp-green' : 'bg-ctp-peach') : 'bg-ctp-surface2')} />
            {statusLabel} · {formatWeekRangeCn(weekStart)}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {done ? (
          <>
            <Button variant="outline" size="sm" onClick={() => onOpen(true)}>查看复盘</Button>
            <Button size="sm" onClick={() => onOpenNextWeek(review.nextWeekStart)}>
              下周草稿<ArrowRight data-icon="inline-end" />
            </Button>
          </>
        ) : (
          <Button variant={review ? 'default' : 'outline'} size="sm" onClick={() => onOpen(false)}>
            {review ? '继续填写反馈' : '开始本周复盘'}
          </Button>
        )}
      </div>
    </section>
  );
}
