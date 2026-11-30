'use client';

import { Card } from '@/components/ui/card';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { Button } from '@/components/ui/button';

import {
  buildMonthGrid,
  formatDateCn,
  formatMonthCn,
  monthOfDate,
  shiftMonth,
} from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, sourceLabel, sourceStatusVariant } from './shared';

export function CalendarView({
  month,
  date,
  session,
  snapshot,
}: {
  month: string;
  date: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const monthData = snapshot.calendarMonths[month];
  const dayData = snapshot.calendarDays[date];
  const activeDateSet = new Set(monthData?.dates ?? []);
  const weeks = buildMonthGrid(month);
  const actions = dayData?.actions ?? [];

  function switchMonth(delta: number) {
    const nextMonth = shiftMonth(month, delta);
    const nextDate = nextMonth === monthOfDate(snapshot.today) ? snapshot.today : `${nextMonth}-01`;
    void session.navigate({ view: 'calendar', month: nextMonth, date: nextDate });
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">CALENDAR · {snapshot.timeZone}</span>
        <h1>进度日历</h1>
        <p>按用户日历时区展示已确认每周规划的行动安排，以及经评估有收益的计划外行动（不含未确认草稿与杂项）。</p>
      </div>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2>{formatMonthCn(month)}</h2>
            <p>
              当日有行动安排或产出记录（点击日期查看聚合详情）
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1 [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-sm [&_button:hover]:bg-accent">
            <Button type="button" aria-label="上个月" onClick={() => switchMonth(-1)}>
              ‹
            </Button>
            <Button
              type="button"
              className=""
              onClick={() =>
                void session.navigate({
                  view: 'calendar',
                  month: monthOfDate(snapshot.today),
                  date: snapshot.today,
                })
              }
            >
              今天
            </Button>
            <Button type="button" aria-label="下个月" onClick={() => switchMonth(1)}>
              ›
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-7 text-center text-xs text-ctp-subtext1">
          {['一', '二', '三', '四', '五', '六', '日'].map(label => (
            <span key={label}>{label}</span>
          ))}
        </div>

        <div className="grid grid-cols-7 overflow-hidden rounded-lg border">
          {weeks.flatMap(week =>
            week.map(cell => {
              const hasActivity = activeDateSet.has(cell.date);
              const isSelected = cell.date === date;
              const isToday = cell.date === snapshot.today;
              return (
                <Button
                  type="button"
                  key={cell.date}
                  variant="ghost"
                  className={[
                    'flex h-16 min-w-0 flex-col items-start justify-start rounded-none border-b border-r p-2 text-left sm:h-24',
                    cell.inMonth ? 'text-foreground' : 'text-ctp-subtext1',
                    isSelected ? 'bg-ctp-crust ring-2 ring-inset ring-ctp-mauve' : '',
                    hasActivity ? 'font-semibold' : '',
                    isToday ? 'decoration-ctp-mauve decoration-2 underline underline-offset-4' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() =>
                    void session.navigate({
                      view: 'calendar',
                      month: monthOfDate(cell.date),
                      date: cell.date,
                    })
                  }
                >
                  <b>{cell.day}</b>
                  {hasActivity && <small className="text-[10px] text-ctp-subtext1">有行动</small>}
                </Button>
              );
            }),
          )}
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <strong>{formatDateCn(date)} 的行动详情</strong>
            <Button variant="link"
              type="button"
              className="text-sm font-medium underline-offset-4 hover:underline"
              onClick={() => session.openFeedbackModal({ defaultDate: date })}
            >
              ＋ 补报这天的计划外事情
            </Button>
          </div>

          {actions.length === 0 ? (
            <p className="text-sm text-ctp-subtext1">这一天没有已确认规划行动或有收益计划外行动。</p>
          ) : (
            <div className="space-y-3">
              {actions.map(action => (
                <Card className="space-y-2 rounded-lg border p-4 text-sm" key={action.actionId}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Status variant={sourceStatusVariant(action.source)}><StatusIndicator /><StatusLabel>{sourceLabel(action.source)}</StatusLabel></Status>
                    <span className="rounded-full bg-muted px-2 py-1 text-xs">{formatCompletionPercent(action.completion)}</span>
                    <GoalBadgeList
                      goals={action.goals}
                      onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Button variant="link"
                      type="button"
                      className="text-left font-semibold hover:underline"
                      onClick={() => void session.navigate({ view: 'action', actionId: action.actionId })}
                    >
                      {action.title}
                    </Button>
                    {action.source === 'planned' && (
                      <Button variant="link"
                        type="button"
                        className="text-sm font-medium underline-offset-4 hover:underline"
                        onClick={() =>
                          session.openFeedbackModal({
                            actionId: action.actionId,
                            actionTitle: action.title,
                            defaultDate: date,
                          })
                        }
                      >
                        反馈 →
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </Card>
    </>
  );
}
