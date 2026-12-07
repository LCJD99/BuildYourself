'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { CircularProgressCombined } from '@/components/ui/circular-progress';
import { GripVertical } from 'lucide-react';

import { Stat, StatLabel, StatValue, StatDescription } from '@/components/ui/stat';
import { useEffect, useState } from 'react';
import { formatDateCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, sourceLabel, sourceStatusVariant } from './shared';

const DAILY_QUOTES = [
  '不必一次做到完美，先完成今天能做的一小步。',
  '稳定的行动，比偶尔的全力以赴更有力量。',
  '把注意力放回当下，你正在为自己积累改变。',
  '今天的每一点投入，都会成为明天的底气。',
  '允许节奏有快有慢，只要方向仍然清晰。',
  '先开始，再做好；行动会让答案慢慢出现。',
  '照顾好精力，也照顾好想变好的自己。',
];

export function TodayView({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [actionOrder, setActionOrder] = useState<string[]>([]);
  const [draggedAction, setDraggedAction] = useState<string | null>(null);
  const day = snapshot.calendarDays[snapshot.today];
  const actions = day?.actions ?? [];
  const orderedActions = [...actions].sort((a, b) => {
    const aIndex = actionOrder.indexOf(a.actionId);
    const bIndex = actionOrder.indexOf(b.actionId);
    return (aIndex < 0 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex < 0 ? Number.MAX_SAFE_INTEGER : bIndex);
  });
  const weekBundle = snapshot.weeklyPlans[snapshot.currentWeekStart];
  const completedCount = actions.filter(item => item.completion !== null && item.completion >= 1).length;
  const recentMisc = snapshot.recentMiscIds
    .map(id => snapshot.feedbackRecords[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.kind === 'misc'));

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`buildyourself-action-order:${snapshot.today}`) ?? '[]');
      if (Array.isArray(saved) && saved.every(id => typeof id === 'string')) setActionOrder(saved);
    } catch { /* use the current action order */ }
  }, [snapshot.today]);

  function moveAction(targetId: string) {
    if (!draggedAction || draggedAction === targetId) return;
    setActionOrder(current => {
      const ids = orderedActions.map(action => action.actionId).filter(id => id !== draggedAction);
      ids.splice(ids.indexOf(targetId), 0, draggedAction);
      localStorage.setItem(`buildyourself-action-order:${snapshot.today}`, JSON.stringify(ids));
      return ids;
    });
    setDraggedAction(null);
  }

  const weekStatusText = weekBundle?.activePlan
    ? `已确认 v${weekBundle.activeRevision}`
    : weekBundle?.draft
      ? `待确认草稿 v${weekBundle.draft.revision}`
      : '尚未生成';
  const quoteIndex = Math.floor(Date.parse(`${snapshot.today}T00:00:00Z`) / 86400000) % DAILY_QUOTES.length;

  return (
    <>
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
        <div>
          <h1>今天的待办清单</h1>
          <span className="mt-1 block text-sm text-ctp-subtext1">{formatDateCn(snapshot.today)}</span>
          <p>
            仅展示已确认周规划的今日安排与当天有收益的计划外行动。完成后直接用自然语言反馈，由 Agent 评估完成度、置信度与属性贡献。
          </p>
        </div>
        <Button
          type="button"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
          onClick={() => session.openFeedbackModal({ defaultDate: snapshot.today })}
        >
          补充事情 / 反馈 <span>→</span>
        </Button>
      </div>

      <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-[1fr_0.5fr_0.5fr_minmax(0,1.5fr)] [&>*]:h-full [&_[data-slot=stat]]:gap-x-2 [&_[data-slot=stat]]:p-2.5 [&_[data-slot=stat-value]]:text-xl">
        <Stat>
          <StatLabel>今日待办</StatLabel>
          <StatValue>{completedCount}<small> / {actions.length}</small></StatValue>
          <StatDescription>已完整反馈 / 今日总计</StatDescription>
        </Stat>

        <Button
          type="button"
          variant="ghost" className="h-full w-full p-0 text-left"
          onClick={() => void session.navigate({ view: 'goals' })}
        >
          <Stat className="h-full w-full"><StatLabel>已启用长期目标</StatLabel><StatValue>{snapshot.goals.length}</StatValue></Stat>
        </Button>

        <Button
          type="button"
          variant="ghost" className="h-full w-full p-0 text-left"
          onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
        >
          <Stat className="h-full w-full"><StatLabel>本周规划状态</StatLabel><StatValue className="text-lg">{weekStatusText}</StatValue></Stat>
        </Button>

        <div className="flex min-w-0 items-center gap-3 rounded-lg border border-ctp-mauve/20 bg-ctp-mauve/5 px-3 py-2.5">
          <span aria-hidden="true" className="text-xl">✦</span>
          <div className="min-w-0">
            <span className="block text-xs font-medium text-ctp-mauve">每日一句</span>
            <p className="mt-0.5 text-sm leading-5">{DAILY_QUOTES[quoteIndex]}</p>
          </div>
        </div>
      </div>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">TODAY ACTIONS</span>
            <h2>
              今日安排与产出 <small>{actions.length}</small>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-ctp-subtext1">按 actionId 聚合多目标 · 具体执行时刻由你决定</span>
            <Button variant="outline"
              type="button"
              className="rounded-md border px-3 py-2 text-sm hover:bg-accent"
              onClick={() => session.openFeedbackModal({ defaultDate: snapshot.today })}
            >
              ＋ 记录计划外事情
            </Button>
          </div>
        </div>

        {actions.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed p-6 text-sm text-ctp-subtext1 [&_strong]:text-foreground">
            <strong>今日暂无已确认行动</strong>
            <p>
              {weekBundle?.draft
                ? '本周已有待确认的规划草稿，确认后今日行动会出现在这里。'
                : '可以先点击左侧「新建长期目标」澄清目标，或直接记录今天完成的计划外事情。'}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {weekBundle?.draft ? (
                <Button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
                  onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
                >
                  前往确认本周规划 →
                </Button>
              ) : (
                <Button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
                  onClick={() => session.startNewGoalDraft()}
                >
                  ＋ 澄清第一个长期目标
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {orderedActions.map(action => {
              return (
                <Card
                  key={action.actionId}
                  draggable
                  onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; setDraggedAction(action.actionId); }}
                  onDragEnd={() => setDraggedAction(null)}
                  onDragOver={event => event.preventDefault()}
                  onDrop={event => { event.preventDefault(); moveAction(action.actionId); }}
                  className={`flex flex-col gap-4 p-4 transition-opacity sm:flex-row sm:items-center ${draggedAction === action.actionId ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'}`}
                >
                  <GripVertical aria-label="拖动调整行动顺序" className="size-4 shrink-0 self-center text-ctp-subtext1" />
                  <CircularProgressCombined value={action.completion === null ? null : Math.round(action.completion * 100)} size={44} aria-label={formatCompletionPercent(action.completion)} />
                  <div className="min-w-0 flex-1 space-y-2 text-sm [&_p]:text-ctp-subtext1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Status variant={sourceStatusVariant(action.source)}><StatusIndicator /><StatusLabel>{sourceLabel(action.source)}</StatusLabel></Status>
                      <GoalBadgeList
                        goals={action.goals}
                        onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="link" className="h-auto p-0 text-left font-semibold"
                      onClick={() => void session.navigate({ view: 'action', actionId: action.actionId })}
                    >
                      {action.title}
                    </Button>
                    {action.description && <p>{action.description}</p>}
                  </div>
                  {action.source === 'planned' && (
                    <div className="flex items-center">
                      <Button variant="link"
                        type="button"
                        className="text-sm font-medium underline-offset-4 hover:underline"
                        onClick={() =>
                          session.openFeedbackModal({
                            actionId: action.actionId,
                            actionTitle: action.title,
                            defaultDate: snapshot.today,
                          })
                        }
                      >
                        反馈进展 →
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </Card>

      {recentMisc.length > 0 && (
        <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
            <div>
              <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">MISC RECORDS</span>
              <h2>最近杂项记录 <small>{recentMisc.length}</small></h2>
            </div>
            <span className="text-xs text-ctp-subtext1">经评估无属性收益的事情保留在这里，不虚增目标进度</span>
          </div>
          <div className="space-y-2">
            {recentMisc.map(item => (
              <Button
                type="button"
                variant="outline" className="h-auto w-full justify-between gap-4 whitespace-normal p-4 text-left [&_small]:block [&_small]:text-ctp-subtext1"
                key={item.id}
                onClick={() => void session.openMiscDetail(item.id)}
              >
                <div>
                  <strong>{item.misc?.title ?? item.message}</strong>
                  <small>{item.performedOn ?? snapshot.today} · {item.assessment.reply}</small>
                </div>
                <span>查看评估 →</span>
              </Button>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
