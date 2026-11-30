'use client';

import { monthOfDate } from '../domain/calendar';
import { canNavigateBack } from '../domain/navigation';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ActionDetailView } from './ActionDetailView';
import { AttributeDetailView } from './AttributeDetailView';
import { CalendarView } from './CalendarView';
import { FeedbackModal } from './FeedbackModal';
import { GoalDetailView } from './GoalDetailView';
import { GoalDraftDrawer } from './GoalDraftDrawer';
import { GoalsView } from './GoalsView';
import { MiscModal } from './MiscModal';
import { ErrorBanner, routeTitle } from './shared';
import { TodayView } from './TodayView';
import { WeeklyPlanView } from './WeeklyPlanView';
import { WeeklyReviewView } from './WeeklyReviewView';

export function WorkspaceShell({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const { route, overlay } = snapshot.navigation;
  const todayActions = snapshot.calendarDays[snapshot.today]?.actions ?? [];
  const pendingTodayCount = todayActions.filter(item => item.completion === null || item.completion < 1).length;

  return (
    <main className={`demo-shell${route.view === 'calendar' ? ' calendar-mode' : ''}`}>
      <aside className="sidebar">
        <button
          type="button"
          className="brand"
          onClick={() => void session.navigate({ view: 'today' })}
        >
          <span className="brand-mark">枝</span>
          <span>
            <strong>BuildYourself</strong>
            <small>长期目标与行动管理</small>
          </span>
        </button>

        <button type="button" className="add-goal" onClick={() => session.startNewGoalDraft()}>
          <b>＋</b> 新建长期目标
        </button>

        <nav className="nav-list" aria-label="主导航">
          <button
            type="button"
            className={route.view === 'today' ? 'active' : ''}
            onClick={() => void session.navigate({ view: 'today' })}
          >
            ◷ <span>今日行动</span>
            <em>{pendingTodayCount}</em>
          </button>
          <button
            type="button"
            className={route.view === 'weekly-plan' ? 'active' : ''}
            onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
          >
            ☷ <span>每周规划</span>
          </button>
          <button
            type="button"
            className={['goals', 'goal', 'attribute'].includes(route.view) ? 'active' : ''}
            onClick={() => void session.navigate({ view: 'goals' })}
          >
            ⌘ <span>长期目标</span>
            <em>{snapshot.goals.length}</em>
          </button>
          <button
            type="button"
            className={route.view === 'calendar' ? 'active' : ''}
            onClick={() =>
              void session.navigate({
                view: 'calendar',
                month: monthOfDate(snapshot.today),
                date: snapshot.today,
              })
            }
          >
            ▦ <span>进度日历</span>
          </button>
          <button
            type="button"
            className={route.view === 'review' ? 'active' : ''}
            onClick={() => void session.navigate({ view: 'review', weekStart: snapshot.currentWeekStart })}
          >
            ↻ <span>周复盘</span>
          </button>
        </nav>

        <div className="sidebar-label">
          我的长期目标 <span>{snapshot.goals.length}</span>
        </div>
        <div className="goal-list">
          {snapshot.goals.map(goal => {
            const isSelected = (route.view === 'goal' || route.view === 'attribute') && route.goalId === goal.id;
            return (
              <button
                type="button"
                key={goal.id}
                className={`goal-list-item ${isSelected ? 'selected' : ''}`}
                onClick={() => void session.navigate({ view: 'goal', goalId: goal.id })}
              >
                <span className="domain-icon green">目</span>
                <span>
                  <strong>{goal.title}</strong>
                  <small>{goal.attributes.length} 个属性</small>
                </span>
              </button>
            );
          })}
        </div>

        <div className="sidebar-foot">
          <span>
            <i /> 已连接 /api/v2
          </span>
          <small>前后端分离 · 状态刷新可恢复</small>
        </div>
      </aside>

      <section className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            {canNavigateBack(snapshot.navigation) && (
              <button type="button" className="topbar-back" onClick={() => void session.goBack()}>
                ← 返回
              </button>
            )}
            <span>
              工作空间 / <b>{routeTitle(route)}</b>
            </span>
          </div>
          <div className="v2-topbar-actions">
            <button type="button" className="agent-trigger" onClick={() => session.openGoalDraftDrawer()}>
              {snapshot.activeDraft ? `✦ 继续目标草稿 (v${snapshot.activeDraft.draft.revision})` : '✦ 目标澄清'}
            </button>
          </div>
        </header>

        <div className="content">
          {snapshot.booting && <p className="v2-booting">正在同步最新业务状态…</p>}
          <ErrorBanner error={snapshot.globalError} />

          {route.view === 'today' && <TodayView session={session} snapshot={snapshot} />}
          {route.view === 'weekly-plan' && (
            <WeeklyPlanView weekStart={route.weekStart} session={session} snapshot={snapshot} />
          )}
          {route.view === 'goals' && <GoalsView session={session} snapshot={snapshot} />}
          {route.view === 'goal' && (
            <GoalDetailView goalId={route.goalId} session={session} snapshot={snapshot} />
          )}
          {route.view === 'attribute' && (
            <AttributeDetailView
              goalId={route.goalId}
              attributeId={route.attributeId}
              session={session}
              snapshot={snapshot}
            />
          )}
          {route.view === 'action' && (
            <ActionDetailView actionId={route.actionId} session={session} snapshot={snapshot} />
          )}
          {route.view === 'calendar' && (
            <CalendarView month={route.month} date={route.date} session={session} snapshot={snapshot} />
          )}
          {route.view === 'review' && (
            <WeeklyReviewView weekStart={route.weekStart} session={session} snapshot={snapshot} />
          )}
        </div>
      </section>

      {overlay.kind === 'goal-draft' && <GoalDraftDrawer session={session} snapshot={snapshot} />}
      {overlay.kind === 'feedback' && (
        <FeedbackModal
          actionId={overlay.actionId}
          actionTitle={overlay.actionTitle}
          defaultDate={overlay.defaultDate}
          session={session}
          snapshot={snapshot}
        />
      )}
      {overlay.kind === 'misc-detail' && (
        <MiscModal feedbackId={overlay.feedbackId} session={session} snapshot={snapshot} />
      )}
    </main>
  );
}
