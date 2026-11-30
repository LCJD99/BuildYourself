'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { CircularProgressCombined } from '@/components/ui/circular-progress';

import { Stat, StatLabel, StatValue, StatDescription } from '@/components/ui/stat';
import { formatDateCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, sourceLabel, sourceStatusVariant } from './shared';

export function TodayView({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const day = snapshot.calendarDays[snapshot.today];
  const actions = day?.actions ?? [];
  const weekBundle = snapshot.weeklyPlans[snapshot.currentWeekStart];
  const completedCount = actions.filter(item => item.completion !== null && item.completion >= 1).length;
  const recentMisc = snapshot.recentMiscIds
    .map(id => snapshot.feedbackRecords[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.kind === 'misc'));

  const weekStatusText = weekBundle?.activePlan
    ? `已确认 v${weekBundle.activeRevision}`
    : weekBundle?.draft
      ? `待确认草稿 v${weekBundle.draft.revision}`
      : '尚未生成';

  return (
    <>
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
        <div>
          <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">{formatDateCn(snapshot.today)} · {snapshot.timeZone}</span>
          <h1>今天的行动清单</h1>
          <p>
            仅展示已确认周规划的今日安排与当天有收益的计划外行动。完成后直接用自然语言反馈，由 Agent 评估完成度、置信度与属性贡献。
          </p>
        </div>
        <Button
          type="button"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
          onClick={() => session.openFeedbackModal({ defaultDate: snapshot.today })}
        >
          自然语言反馈 / 补充事情 <span>→</span>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Button
          type="button"
          variant="ghost" className="h-auto w-full p-0 text-left"
          onClick={() => void session.navigate({ view: 'goals' })}
        >
          <Stat className="w-full"><StatLabel>已启用长期目标</StatLabel><StatValue>{snapshot.goals.length}</StatValue><StatDescription>查看目标与属性进展</StatDescription></Stat>
        </Button>

        <Stat>
          <StatLabel>今日行动</StatLabel>
          <StatValue>{completedCount}<small> / {actions.length}</small></StatValue>
          <StatDescription>已完整反馈 / 今日总计</StatDescription>
        </Stat>

        <Button
          type="button"
          variant="ghost" className="h-auto w-full p-0 text-left"
          onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
        >
          <Stat className="w-full"><StatLabel>本周规划状态</StatLabel><StatValue className="text-lg">{weekStatusText}</StatValue><StatDescription>{weekBundle?.draft ? '点击核对并确认草稿' : '查看或调整本周规划'}</StatDescription></Stat>
        </Button>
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
            {actions.map(action => {
              return (
                <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center" key={action.actionId}>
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
