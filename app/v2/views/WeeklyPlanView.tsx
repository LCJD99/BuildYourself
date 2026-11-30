'use client';

import { useState, type FormEvent } from 'react';
import { formatDateCn, formatWeekRangeCn, shiftWeekStart } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner, generationStatusLabel, GoalBadgeList } from './shared';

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
  const reply = snapshot.weeklyPlanReplies[weekStart] ?? shownPlan?.reply ?? null;
  const isBusy = snapshot.busy.weeklyPlan;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    await session.sendWeeklyPlanMessage(weekStart, trimmed);
    setMessage('');
  }

  return (
    <>
      <div className="page-title">
        <span className="overline">WEEKLY PLAN · {weekStart}</span>
        <div className="v2-title-row">
          <div>
            <h1>每周规划（{formatWeekRangeCn(weekStart)}）</h1>
            <p>支持用自然语言调整草稿版行动分布；确认后才会成为该周生效规划并反映在日历与今日视图中。</p>
          </div>
          <div className="calendar-nav">
            <button
              type="button"
              aria-label="上一周"
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: shiftWeekStart(weekStart, -1) })}
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="回到本周"
              className="v2-nav-today"
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
            >
              本周
            </button>
            <button
              type="button"
              aria-label="下一周"
              onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: shiftWeekStart(weekStart, 1) })}
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <ErrorBanner error={snapshot.weeklyPlanError} />

      {snapshot.goalConfirmRecovery && snapshot.goalConfirmRecovery.weekStart === weekStart && (
        <div className="v2-alert v2-alert-conflict">
          <strong>
            长期目标已启用，首周规划状态：{generationStatusLabel(snapshot.goalConfirmRecovery.generation.status)}
          </strong>
          {snapshot.goalConfirmRecovery.generation.error && <p>{snapshot.goalConfirmRecovery.generation.error}</p>}
          {snapshot.goalConfirmRecovery.generation.status === 'failed' && (
            <button
              type="button"
              className="primary"
              disabled={snapshot.busy.confirmGoal}
              onClick={() =>
                void session.retryGoalWeeklyPlan(
                  snapshot.goalConfirmRecovery!.goalId,
                  snapshot.goalConfirmRecovery!.weekStart,
                )
              }
            >
              {snapshot.busy.confirmGoal ? '重试生成中…' : '沿用已启用目标重试生成'}
            </button>
          )}
        </div>
      )}

      <section className="panel">
        <div className="section-head">
          <div>
            <span className="overline">PLAN VERSIONS</span>
            <h2>
              {draft ? `待确认草稿 v${draft.revision}` : activePlan ? `已生效规划 v${activePlan.revision}` : '本周尚无规划'}
            </h2>
          </div>
          <div className="v2-plan-badges">
            {generation && (!shownPlan || generation.status !== 'not_started') && (
              <span className={`v2-status-pill gen-${generation.status}`}>
                {generationStatusLabel(generation.status)}
              </span>
            )}
            {activePlan && <span className="v2-status-pill confirmed">生效版 v{activePlan.revision}</span>}
            {draft && <span className="v2-status-pill draft">草稿 v{draft.revision}</span>}
          </div>
        </div>

        {draft && activePlan && (
          <div className="mode-switch" role="tablist" aria-label="规划版本切换">
            <button
              type="button"
              className={viewMode === 'draft' ? 'active' : ''}
              onClick={() => setViewMode('draft')}
            >
              待确认草稿（v{draft.revision}）
            </button>
            <button
              type="button"
              className={viewMode === 'active' ? 'active' : ''}
              onClick={() => setViewMode('active')}
            >
              当前生效规划（v{activePlan.revision}）
            </button>
          </div>
        )}

        {reply && (
          <div className="v2-agent-note">
            <span>Agent 说明</span>
            <p>{reply}</p>
          </div>
        )}

        {!shownPlan ? (
          <div className="v2-empty">
            <strong>该周暂无已生成的规划</strong>
            <p>确认新长期目标或完成上周周复盘后，系统会自动生成本周或下周的规划草稿。</p>
          </div>
        ) : shownPlan.actions.length === 0 ? (
          <div className="v2-empty">
            <strong>该版本中暂无行动安排</strong>
            <p>可以通过下方自然语言输入框让 Agent 补充或调整行动。</p>
          </div>
        ) : (
          <div className="v2-week-actions">
            {shownPlan.actions.map(action => (
              <article className="v2-plan-action-card" key={`${action.actionId}-${action.scheduledDate}`}>
                <div className="v2-plan-action-date">{formatDateCn(action.scheduledDate)}</div>
                <div className="v2-plan-action-body">
                  <GoalBadgeList
                    goals={action.goals}
                    onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                  />
                  {shownPlan.status === 'confirmed' ? (
                    <button
                      type="button"
                      className="v2-action-title-btn"
                      onClick={() => void session.navigate({ view: 'action', actionId: action.actionId })}
                    >
                      {action.title}
                    </button>
                  ) : (
                    <strong>{action.title}</strong>
                  )}
                  {action.description && <p>{action.description}</p>}
                </div>
              </article>
            ))}
          </div>
        )}

        {shownPlan && (
          <form className="v2-inline-form" onSubmit={event => void handleSubmit(event)}>
            <label>
              <span>用自然语言调整本版周规划</span>
              <textarea
                rows={2}
                value={message}
                disabled={isBusy}
                onChange={event => setMessage(event.target.value)}
                placeholder="例如：把英文介绍练习挪到周三；周六不要安排高强度训练。"
              />
            </label>
            <div className="v2-inline-form-actions">
              <button type="submit" className="secondary-btn" disabled={isBusy || !message.trim()}>
                {isBusy ? '调整中…' : '提交调整意见'}
              </button>
              {draft && (
                <button
                  type="button"
                  className="primary"
                  disabled={isBusy}
                  onClick={() => void session.confirmWeeklyPlan(weekStart)}
                >
                  {isBusy ? '确认中…' : `确认并生效（v${draft.revision}） ✓`}
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </>
  );
}
