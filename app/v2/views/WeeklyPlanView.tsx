'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';

import { useState, type FormEvent } from 'react';
import { addCalendarDays, formatDateCn, formatWeekRangeCn, shiftWeekStart } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Banner, BannerTitle, BannerDescription } from '@/components/ui/banner';
import { Badge } from '@/components/ui/badge';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { ErrorBanner, generationStatusLabel, generationStatusVariant, GoalBadgeList } from './shared';
import { WeeklyReviewResultView } from './WeeklyReviewResultView';
import { WeeklyReviewDialog } from './WeeklyReviewDialog';
import { CalendarCheck2, ChevronDown } from 'lucide-react';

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
  const [viewMode, setViewMode] = useState<'draft' | 'active'>('draft');
  const [reviewWeek, setReviewWeek] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewResultOnly, setReviewResultOnly] = useState(false);

  const bundle = snapshot.weeklyPlans[weekStart];
  const draft = bundle?.draft ?? null;
  const activePlan = bundle?.activePlan ?? null;
  const generation = bundle?.generation;
  const shownPlan = viewMode === 'active' && activePlan ? activePlan : (draft ?? activePlan);
  const reply = viewMode === 'active' && activePlan ? activePlan.reply : snapshot.weeklyPlanReplies[weekStart] ?? shownPlan?.reply ?? null;
  const isBusy = snapshot.busy.weeklyPlan;
  const days = Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index));
  const columns = Object.fromEntries(days.map(day => [day, shownPlan?.actions.filter(action => action.scheduledDate === day) ?? []]));
  const review = snapshot.weeklyReviews[weekStart]?.review ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    await session.sendWeeklyPlanMessage(weekStart, trimmed);
    setMessage('');
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!isBusy && message.trim()) event.currentTarget.form?.requestSubmit();
  }

  function openReview(resultOnly = false) {
    setReviewWeek(weekStart);
    setReviewOpen(true);
    setReviewResultOnly(resultOnly);
    void session.loadWeeklyReview(weekStart);
  }

  const reviewCard = (
    <div className="flex min-h-40 min-w-0 flex-col gap-2 rounded-lg border border-ctp-blue/30 bg-ctp-blue/5 p-3">
      <div className="flex flex-col gap-1 text-sm [&_span]:text-xs [&_span]:text-ctp-subtext1"><strong>周复盘</strong><span>{formatWeekRangeCn(weekStart)}</span></div>
      <WeeklyReviewResultView weekStart={weekStart} session={session} snapshot={snapshot} onStart={() => openReview(true)} compact />
    </div>
  );

  const reviewAction = (
    <Button
      type="button"
      variant="outline"
      className="w-full justify-start gap-2 border-ctp-blue/30 bg-ctp-blue/5 px-3 py-2 text-left text-xs hover:bg-ctp-blue/10"
      onClick={() => openReview(false)}
    >
      <CalendarCheck2 className="size-4 shrink-0 text-ctp-blue" />
      <span><strong className="block">周复盘</strong><span className="block font-normal text-ctp-subtext1">{review ? (review.status === 'draft_generated' ? '查看复盘结果' : '继续填写反馈') : '生成本周总结'}</span></span>
    </Button>
  );

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">WEEKLY PLAN · {weekStart}</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>每周规划（{formatWeekRangeCn(weekStart)}）</h1>
            <p>拖动任务到其他日期，或用自然语言调整；确认后生效。</p>
          </div>
          <div className="flex shrink-0 items-center gap-1 [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-sm [&_button:hover]:bg-accent">
            <Button variant="outline"
              type="button"
              aria-label="上一周"
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: shiftWeekStart(weekStart, -1) })}
            >
              ‹
            </Button>
            <Button variant="outline"
              type="button"
              aria-label="回到本周"
              className=""
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
            >
              本周
            </Button>
            <Button variant="outline"
              type="button"
              aria-label="下一周"
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: shiftWeekStart(weekStart, 1) })}
            >
              ›
            </Button>
          </div>
        </div>
      </div>

      <ErrorBanner error={snapshot.weeklyPlanError} />

      {snapshot.goalConfirmRecovery && snapshot.goalConfirmRecovery.weekStart === weekStart && (
        <Banner dismissible={false} className="rounded-lg border bg-muted p-4 text-sm">
          <BannerTitle>长期目标已启用，首周规划状态：</BannerTitle>
          <Status variant={generationStatusVariant(snapshot.goalConfirmRecovery.generation.status)}><StatusIndicator /><StatusLabel>{generationStatusLabel(snapshot.goalConfirmRecovery.generation.status)}</StatusLabel></Status>
          {snapshot.goalConfirmRecovery.generation.error && <BannerDescription>{snapshot.goalConfirmRecovery.generation.error}</BannerDescription>}
          {snapshot.goalConfirmRecovery.generation.status === 'failed' && (
            <Button
              type="button"
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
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

      <Card className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">PLAN VERSIONS</span>
            <h2>
              {shownPlan ? `${shownPlan.status === 'confirmed' ? '已生效规划' : '待确认草稿'} v${shownPlan.revision}` : '本周尚无规划'}
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {generation && (!shownPlan || generation.status !== 'not_started') && (
              <Status variant={generationStatusVariant(generation.status)}><StatusIndicator /><StatusLabel>{generationStatusLabel(generation.status)}</StatusLabel></Status>
            )}
            {activePlan && <Badge variant="secondary">生效版 v{activePlan.revision}</Badge>}
            {draft && <Badge variant="outline">草稿 v{draft.revision}</Badge>}
          </div>
        </div>

        {draft && activePlan && (
          <Tabs value={viewMode} onValueChange={value => setViewMode(value as "draft" | "active")} className="mb-2">
            <TabsList aria-label="规划版本切换"><TabsTrigger value="draft">待确认草稿（v{draft.revision}）</TabsTrigger><TabsTrigger value="active">当前生效规划（v{activePlan.revision}）</TabsTrigger></TabsList>
          </Tabs>
        )}

        {reply && (
          <div className="my-3 space-y-1 rounded-lg bg-muted px-3 py-2 text-sm [&_span]:font-medium">
            <span>规划说明</span>
            <p>{reply}</p>
          </div>
        )}

        {!shownPlan ? (
          <div className="space-y-2 rounded-lg border border-dashed px-4 py-5 text-sm text-ctp-subtext1 [&_strong]:text-foreground">
            <strong>该周暂无已生成的规划</strong>
            <p>确认新长期目标或完成上周周复盘后，系统会自动生成本周或下周的规划草稿。</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {days.map((day, index) => (
                <div key={day} className="flex min-h-40 min-w-0 flex-col gap-2 rounded-lg border border-ctp-surface0 bg-ctp-mantle p-3" onDragOver={event => { if (draggedAction && !isBusy) event.preventDefault(); }} onDrop={event => { event.preventDefault(); const action = shownPlan.actions.find(item => item.actionId === draggedAction); setDraggedAction(null); if (!action || action.scheduledDate === day || isBusy) return; void session.sendWeeklyPlanMessage(weekStart, `请将行动 ID ${action.actionId} 的日期调整为 ${day}，其他行动保持不变。`); }}>
                  <div className="flex flex-col gap-1 text-sm [&_span]:text-xs [&_span]:text-ctp-subtext1"><strong>周{["一", "二", "三", "四", "五", "六", "日"][index]}</strong><span>{formatDateCn(day)}</span></div>
                  {columns[day].map(action => (
                    <div key={`${action.actionId}-${action.scheduledDate}`} draggable={!isBusy && shownPlan === (draft ?? activePlan)} onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; setDraggedAction(action.actionId); }} onDragEnd={() => setDraggedAction(null)} className="cursor-grab space-y-2 rounded-lg border bg-card p-3 text-sm shadow-sm active:cursor-grabbing [&_p]:text-xs [&_p]:text-ctp-subtext1">
                      <GoalBadgeList goals={action.goals} onSelectGoal={goalId => void session.navigate({ view: "goal", goalId })} />
                      <div className="flex items-start gap-1.5">
                        {shownPlan.status === "confirmed" ? (
                          <Button type="button" variant="link" className="h-auto min-w-0 flex-1 whitespace-normal p-0 text-left font-semibold" onClick={() => void session.navigate({ view: "action", actionId: action.actionId })}>{action.title}</Button>
                        ) : <strong className="min-w-0 flex-1">{action.title}</strong>}
                        {action.description && (
                          <details className="group/description relative shrink-0 text-xs text-ctp-subtext1">
                            <summary aria-label={`展开${action.title}的说明`} title="展开说明" className="mt-0.5 flex cursor-pointer list-none items-center hover:text-foreground [&::-webkit-details-marker]:hidden">
                              <ChevronDown className="size-3.5 transition-transform group-open/description:rotate-180" />
                            </summary>
                            <p className="absolute right-0 top-5 z-20 w-64 whitespace-normal rounded-md border bg-popover p-3 leading-6 text-popover-foreground shadow-lg">{action.description}</p>
                          </details>
                        )}
                      </div>
                    </div>
                  ))}
                  {columns[day].length === 0 && <span className="rounded-md border border-dashed px-2 py-4 text-center text-xs text-ctp-subtext1">暂无安排</span>}
                  {index === 6 && reviewAction}
                </div>
              ))}
              {reviewCard}
          </div>
        )}

        {!shownPlan && <div className="mt-3">{reviewCard}</div>}

        {shownPlan && (
          <form className="mt-4 space-y-3 border-t pt-4 [&_label]:block [&_label]:space-y-2 [&_label]:text-sm [&_textarea]:w-full [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:p-3" onSubmit={event => void handleSubmit(event)}>
            <label>
              <span>用自然语言调整本版周规划</span>
              <Textarea
                rows={2}
                value={message}
                disabled={isBusy}
                onChange={event => setMessage(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="例如：把英文介绍练习挪到周三；周六不要安排高强度训练。"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" type="submit" className="inline-flex items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50" disabled={isBusy || !message.trim()}>
                {isBusy ? '调整中…' : '提交调整意见'}
              </Button>
              {draft && (
                <Button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
                  disabled={isBusy}
                  onClick={() => void session.confirmWeeklyPlan(weekStart)}
                >
                  {isBusy ? '确认中…' : `确认并生效（v${draft.revision}） ✓`}
                </Button>
              )}
            </div>
          </form>
        )}
      </Card>
      {reviewWeek && reviewOpen && <WeeklyReviewDialog weekStart={reviewWeek} session={session} snapshot={snapshot} resultOnly={reviewResultOnly} onContinue={() => setReviewResultOnly(false)} onClose={() => setReviewOpen(false)} />}
    </>
  );
}
