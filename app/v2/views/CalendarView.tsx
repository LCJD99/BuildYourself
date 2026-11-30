'use client';

import {
  buildMonthGrid,
  formatDateCn,
  formatMonthCn,
  monthOfDate,
  shiftMonth,
} from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, sourceLabel } from './shared';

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
      <div className="page-title calendar-page-title">
        <span className="overline">CALENDAR · {snapshot.timeZone}</span>
        <h1>进度日历</h1>
        <p>按用户日历时区展示已确认每周规划的行动安排，以及经评估有收益的计划外行动（不含未确认草稿与杂项）。</p>
      </div>

      <section className="panel calendar-panel">
        <div className="calendar-head">
          <div>
            <h2>{formatMonthCn(month)}</h2>
            <p>
              <i className="dot planned" />当日有行动安排或产出记录（点击日期查看聚合详情）
            </p>
          </div>
          <div className="calendar-nav">
            <button type="button" aria-label="上个月" onClick={() => switchMonth(-1)}>
              ‹
            </button>
            <button
              type="button"
              className="v2-nav-today"
              onClick={() =>
                void session.navigate({
                  view: 'calendar',
                  month: monthOfDate(snapshot.today),
                  date: snapshot.today,
                })
              }
            >
              今天
            </button>
            <button type="button" aria-label="下个月" onClick={() => switchMonth(1)}>
              ›
            </button>
          </div>
        </div>

        <div className="calendar-week">
          {['一', '二', '三', '四', '五', '六', '日'].map(label => (
            <span key={label}>{label}</span>
          ))}
        </div>

        <div className="calendar-grid">
          {weeks.flatMap(week =>
            week.map(cell => {
              const hasActivity = activeDateSet.has(cell.date);
              const isSelected = cell.date === date;
              const isToday = cell.date === snapshot.today;
              return (
                <button
                  type="button"
                  key={cell.date}
                  className={[
                    cell.inMonth ? '' : 'outside-month',
                    isSelected ? 'selected' : '',
                    hasActivity ? 'has-activity' : '',
                    isToday ? 'is-today' : '',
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
                  {hasActivity && <small>有行动</small>}
                </button>
              );
            }),
          )}
        </div>

        <div className="calendar-detail">
          <div className="v2-calendar-detail-head">
            <strong>{formatDateCn(date)} 的行动详情</strong>
            <button
              type="button"
              className="text-button"
              onClick={() => session.openFeedbackModal({ defaultDate: date })}
            >
              ＋ 补报这天的计划外事情
            </button>
          </div>

          {actions.length === 0 ? (
            <p className="v2-muted">这一天没有已确认规划行动或有收益计划外行动。</p>
          ) : (
            <div className="v2-day-actions">
              {actions.map(action => (
                <article className="v2-day-action-card" key={action.actionId}>
                  <div className="v2-action-meta-row">
                    <span className={`action-mode source-${action.source}`}>{sourceLabel(action.source)}</span>
                    <span className="v2-completion-pill">{formatCompletionPercent(action.completion)}</span>
                    <GoalBadgeList
                      goals={action.goals}
                      onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                    />
                  </div>
                  <div className="v2-day-action-foot">
                    <button
                      type="button"
                      className="v2-action-title-btn"
                      onClick={() => void session.navigate({ view: 'action', actionId: action.actionId })}
                    >
                      {action.title}
                    </button>
                    {action.source === 'planned' && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          session.openFeedbackModal({
                            actionId: action.actionId,
                            actionTitle: action.title,
                            defaultDate: date,
                          })
                        }
                      >
                        反馈 →
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
