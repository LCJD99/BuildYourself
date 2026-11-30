'use client';

import { formatDateCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, sourceLabel } from './shared';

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
      <div className="hero">
        <div>
          <span className="overline">{formatDateCn(snapshot.today)} · {snapshot.timeZone}</span>
          <h1>今天的行动清单</h1>
          <p>
            仅展示已确认周规划的今日安排与当天有收益的计划外行动。完成后直接用自然语言反馈，由 Agent 评估完成度、置信度与属性贡献。
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => session.openFeedbackModal({ defaultDate: snapshot.today })}
        >
          自然语言反馈 / 补充事情 <span>→</span>
        </button>
      </div>

      <div className="stat-grid">
        <button
          type="button"
          className="stat-card-button active-goals-card"
          onClick={() => void session.navigate({ view: 'goals' })}
        >
          <span>已启用长期目标</span>
          <strong>{snapshot.goals.length}</strong>
          <p>查看目标与属性进展</p>
        </button>

        <div>
          <span>今日行动</span>
          <strong>
            {completedCount}
            <small> / {actions.length}</small>
          </strong>
          <p>已完整反馈 / 今日总计</p>
        </div>

        <button
          type="button"
          className="stat-card-button"
          onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
        >
          <span>本周规划状态</span>
          <strong className="stat-text-value">{weekStatusText}</strong>
          <p>{weekBundle?.draft ? '点击核对并确认草稿' : '查看或调整本周规划'}</p>
        </button>
      </div>

      <section className="panel">
        <div className="section-head">
          <div>
            <span className="overline">TODAY ACTIONS</span>
            <h2>
              今日安排与产出 <small>{actions.length}</small>
            </h2>
          </div>
          <div className="today-board-actions">
            <span className="section-note">按 actionId 聚合多目标 · 具体执行时刻由你决定</span>
            <button
              type="button"
              className="add-action-button"
              onClick={() => session.openFeedbackModal({ defaultDate: snapshot.today })}
            >
              ＋ 记录计划外事情
            </button>
          </div>
        </div>

        {actions.length === 0 ? (
          <div className="v2-empty">
            <strong>今日暂无已确认行动</strong>
            <p>
              {weekBundle?.draft
                ? '本周已有待确认的规划草稿，确认后今日行动会出现在这里。'
                : '可以先点击左侧「新建长期目标」澄清目标，或直接记录今天完成的计划外事情。'}
            </p>
            <div className="v2-empty-actions">
              {weekBundle?.draft ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
                >
                  前往确认本周规划 →
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() => session.startNewGoalDraft()}
                >
                  ＋ 澄清第一个长期目标
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="action-list">
            {actions.map(action => {
              const isDone = action.completion !== null && action.completion >= 1;
              return (
                <article className={`action-row ${isDone ? 'is-done' : ''}`} key={action.actionId}>
                  <div className={`action-state ${action.completion !== null ? 'done' : 'todo'}`}>
                    {formatCompletionPercent(action.completion)}
                  </div>
                  <div className="action-main">
                    <div className="v2-action-meta-row">
                      <span className={`action-mode source-${action.source}`}>{sourceLabel(action.source)}</span>
                      <GoalBadgeList
                        goals={action.goals}
                        onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                      />
                    </div>
                    <button
                      type="button"
                      className="v2-action-title-btn"
                      onClick={() => void session.navigate({ view: 'action', actionId: action.actionId })}
                    >
                      {action.title}
                    </button>
                    {action.description && <p>{action.description}</p>}
                  </div>
                  {action.source === 'planned' && (
                    <div className="v2-row-actions">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          session.openFeedbackModal({
                            actionId: action.actionId,
                            actionTitle: action.title,
                            defaultDate: snapshot.today,
                          })
                        }
                      >
                        反馈进展 →
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {recentMisc.length > 0 && (
        <section className="panel">
          <div className="section-head">
            <div>
              <span className="overline">MISC RECORDS</span>
              <h2>最近杂项记录 <small>{recentMisc.length}</small></h2>
            </div>
            <span className="section-note">经评估无属性收益的事情保留在这里，不虚增目标进度</span>
          </div>
          <div className="v2-misc-list">
            {recentMisc.map(item => (
              <button
                type="button"
                className="v2-misc-item"
                key={item.id}
                onClick={() => void session.openMiscDetail(item.id)}
              >
                <div>
                  <strong>{item.misc?.title ?? item.message}</strong>
                  <small>{item.performedOn ?? snapshot.today} · {item.assessment.reply}</small>
                </div>
                <span>查看评估 →</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
