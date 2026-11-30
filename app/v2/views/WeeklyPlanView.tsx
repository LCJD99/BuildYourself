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
import { Kanban, KanbanBoard, KanbanColumn, KanbanItem } from '@/components/ui/kanban';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { ErrorBanner, generationStatusLabel, generationStatusVariant, GoalBadgeList } from './shared';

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
  const [viewMode, setViewMode] = useState<'draft' | 'active'>('draft');

  const bundle = snapshot.weeklyPlans[weekStart];
  const draft = bundle?.draft ?? null;
  const activePlan = bundle?.activePlan ?? null;
  const generation = bundle?.generation;
  const shownPlan = viewMode === 'active' && activePlan ? activePlan : (draft ?? activePlan);
  const reply = viewMode === 'active' && activePlan ? activePlan.reply : snapshot.weeklyPlanReplies[weekStart] ?? shownPlan?.reply ?? null;
  const isBusy = snapshot.busy.weeklyPlan;
  const days = Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index));
  const columns = Object.fromEntries(days.map(day => [day, shownPlan?.actions.filter(action => action.scheduledDate === day) ?? []]));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    await session.sendWeeklyPlanMessage(weekStart, trimmed);
    setMessage('');
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">WEEKLY PLAN · {weekStart}</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>每周规划（{formatWeekRangeCn(weekStart)}）</h1>
            <p>支持用自然语言调整草稿版行动分布；确认后才会成为该周生效规划并反映在日历与今日视图中。</p>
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

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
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
          <Tabs value={viewMode} onValueChange={value => setViewMode(value as "draft" | "active")}>
            <TabsList aria-label="规划版本切换"><TabsTrigger value="draft">待确认草稿（v{draft.revision}）</TabsTrigger><TabsTrigger value="active">当前生效规划（v{activePlan.revision}）</TabsTrigger></TabsList>
          </Tabs>
        )}

        {reply && (
          <div className="my-4 space-y-1 rounded-lg bg-muted p-4 text-sm [&_span]:font-medium">
            <span>Agent 说明</span>
            <p>{reply}</p>
          </div>
        )}

        {!shownPlan ? (
          <div className="space-y-3 rounded-lg border border-dashed p-6 text-sm text-ctp-subtext1 [&_strong]:text-foreground">
            <strong>该周暂无已生成的规划</strong>
            <p>确认新长期目标或完成上周周复盘后，系统会自动生成本周或下周的规划草稿。</p>
          </div>
        ) : shownPlan.actions.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed p-6 text-sm text-ctp-subtext1 [&_strong]:text-foreground">
            <strong>该版本中暂无行动安排</strong>
            <p>可以通过下方自然语言输入框让 Agent 补充或调整行动。</p>
          </div>
        ) : (
          <Kanban sensors={[]} value={columns} getItemValue={action => `${action.actionId}-${action.scheduledDate}`} getItemLabel={action => action.title}>
            <KanbanBoard className="grid grid-flow-col auto-cols-[minmax(160px,1fr)] gap-3 overflow-x-auto pb-3">
              {days.map((day, index) => (
                <KanbanColumn key={day} value={day} className="flex min-h-48 flex-col gap-2 rounded-lg border border-ctp-surface0 bg-ctp-mantle p-3">
                  <div className="flex flex-col gap-1 text-sm [&_span]:text-xs [&_span]:text-ctp-subtext1"><strong>周{["一", "二", "三", "四", "五", "六", "日"][index]}</strong><span>{formatDateCn(day)}</span></div>
                  {columns[day].map(action => (
                    <KanbanItem key={`${action.actionId}-${action.scheduledDate}`} value={`${action.actionId}-${action.scheduledDate}`} className="space-y-2 rounded-lg border bg-card p-3 text-sm shadow-sm [&_p]:text-xs [&_p]:text-ctp-subtext1">
                      <GoalBadgeList goals={action.goals} onSelectGoal={goalId => void session.navigate({ view: "goal", goalId })} />
                      {shownPlan.status === "confirmed" ? (
                        <Button type="button" variant="link" className="h-auto whitespace-normal p-0 text-left font-semibold" onClick={() => void session.navigate({ view: "action", actionId: action.actionId })}>{action.title}</Button>
                      ) : <strong>{action.title}</strong>}
                      {action.description && <p>{action.description}</p>}
                    </KanbanItem>
                  ))}
                </KanbanColumn>
              ))}
            </KanbanBoard>
          </Kanban>
        )}

        {shownPlan && (
          <form className="mt-6 space-y-3 border-t pt-5 [&_label]:block [&_label]:space-y-2 [&_label]:text-sm [&_textarea]:w-full [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:p-3" onSubmit={event => void handleSubmit(event)}>
            <label>
              <span>用自然语言调整本版周规划</span>
              <Textarea
                rows={2}
                value={message}
                disabled={isBusy}
                onChange={event => setMessage(event.target.value)}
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
    </>
  );
}
