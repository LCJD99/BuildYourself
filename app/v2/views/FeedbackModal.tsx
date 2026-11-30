'use client';

import { useState, type FormEvent } from 'react';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner, GoalBadgeList } from './shared';

export function FeedbackModal({
  actionId,
  actionTitle,
  defaultDate,
  session,
  snapshot,
}: {
  actionId: string | null;
  actionTitle: string | null;
  defaultDate: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [message, setMessage] = useState('');
  const [performedOn, setPerformedOn] = useState(defaultDate);

  const result = snapshot.feedbackResult;
  const isBusy = snapshot.busy.feedback;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim()) return;
    await session.submitActionFeedback({
      message,
      actionId,
      performedOn: performedOn || null,
    });
  }

  return (
    <div className="feedback-backdrop" onClick={() => session.closeOverlay()}>
      <section className="feedback-modal" onClick={event => event.stopPropagation()}>
        <header>
          <div>
            <span className="overline">{actionId ? 'PLANNED ACTION FEEDBACK' : 'NATURAL LANGUAGE FEEDBACK'}</span>
            <h2>{actionId ? `反馈：${actionTitle ?? actionId}` : '告诉 Agent 你完成了什么'}</h2>
          </div>
          <button type="button" className="feedback-close" aria-label="关闭" onClick={() => session.closeOverlay()}>
            ×
          </button>
        </header>

        <p className="feedback-intro">
          {actionId
            ? '用自然语言描述本次完成度与过程，Agent 会评估完成度、置信度并计入对应属性增量贡献。'
            : '无需预先选目标。Agent 会自动判断这件事是否对已有目标属性有收益；有收益记为计划外行动，无收益则保留在杂项。'}
        </p>

        <div className="v2-modal-body">
          <ErrorBanner error={snapshot.feedbackError} />

          {result && (
            <div className="v2-feedback-result">
              <div className="v2-feedback-result-head">
                <span className={`v2-kind-badge kind-${result.kind}`}>
                  {result.kind === 'planned_action'
                    ? '计划内行动评估'
                    : result.kind === 'unplanned_action'
                      ? '计划外行动（已关联属性）'
                      : '杂项记录（属性进度不变）'}
                </span>
                {result.idempotent && <small>幂等重试命中已保存结果</small>}
              </div>
              <p className="v2-agent-eval">{result.assessment.reply}</p>
              <div className="v2-assessment-nums">
                <span>完成度：{Math.round(result.assessment.completion * 100)}%</span>
                <span>置信度：{Math.round(result.assessment.confidence * 100)}%</span>
              </div>
              {result.action && (
                <div className="v2-feedback-linked">
                  <GoalBadgeList
                    goals={result.action.goals}
                    onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                  />
                </div>
              )}
              {result.contributions.length > 0 && (
                <ul className="v2-contrib-list">
                  {result.contributions.map(delta => (
                    <li key={delta.id}>
                      属性贡献 +{delta.amount}（累计 {delta.cumulativeAmount}）
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <form onSubmit={event => void handleSubmit(event)}>
          <label className="feedback-action-picker">
            实际发生日期（默认当前日历日期）
            <input
              type="date"
              value={performedOn}
              disabled={isBusy}
              onChange={event => setPerformedOn(event.target.value)}
            />
          </label>
          <textarea
            required
            value={message}
            disabled={isBusy}
            onChange={event => setMessage(event.target.value)}
            placeholder={
              actionId
                ? '例如：完成了提纲和前两段英文演练，后面追问部分明天继续。'
                : '例如：午休时和海外同事聊了 20 分钟需求细节；或者：去超市买了生活用品。'
            }
            autoFocus
          />
          <div>
            <small>提交携带唯一幂等标识，网络异常可直接重试不重复计分</small>
            <button type="submit" className="primary" disabled={isBusy || !message.trim()}>
              {isBusy ? '评估保存中…' : snapshot.feedbackError ? '重试提交 →' : '提交反馈 →'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
