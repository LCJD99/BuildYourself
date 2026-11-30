'use client';

import { formatDateTimeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, GoalBadgeList, ProgressBar, sourceLabel } from './shared';

export function ActionDetailView({
  actionId,
  session,
  snapshot,
}: {
  actionId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const action = snapshot.actionDetails[actionId] ?? null;

  if (!action) {
    return (
      <section className="panel v2-empty">
        <strong>正在加载行动详情…</strong>
      </section>
    );
  }

  return (
    <>
      <div className="page-title action-detail-title">
        <span className="overline">ACTION DETAIL · {action.actionId}</span>
        <div className="v2-title-row">
          <div>
            <h1>{action.title}</h1>
            {action.description && <p>{action.description}</p>}
          </div>
          {action.source === 'planned' && (
            <button
              type="button"
              className="primary"
              onClick={() =>
                session.openFeedbackModal({
                  actionId: action.actionId,
                  actionTitle: action.title,
                  defaultDate: snapshot.today,
                })
              }
            >
              提交 / 追加反馈 →
            </button>
          )}
        </div>
      </div>

      <section className="panel action-detail-panel">
        <div className="section-head">
          <div>
            <span className="overline">ACTION RECORD</span>
            <h2>多目标归属与执行记录</h2>
          </div>
          <span className={`action-detail-status ${action.completion !== null ? 'done' : 'todo'}`}>
            {formatCompletionPercent(action.completion)}
          </span>
        </div>

        <ProgressBar value={(action.completion ?? 0) * 100} />

        <div className="action-detail-grid">
          <div>
            <span>行动来源</span>
            <strong>{sourceLabel(action.source)}</strong>
          </div>
          <div>
            <span>安排日期</span>
            <strong>{action.scheduledDate ?? '计划外'}</strong>
          </div>
          <div>
            <span>实际发生日期</span>
            <strong>{action.performedOn ?? '尚未记录'}</strong>
          </div>
          <div>
            <span>当前完成度</span>
            <strong>{formatCompletionPercent(action.completion)}</strong>
          </div>
          <div>
            <span>跨周延续周次</span>
            <strong>{action.weekStarts.length ? action.weekStarts.join(' · ') : '单次 / 计划外'}</strong>
          </div>
        </div>

        <div className="v2-action-links-box">
          <span>关联长期目标与属性（可点击跳转）</span>
          <GoalBadgeList
            goals={action.goals}
            onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
          />
        </div>
      </section>

      <section className="panel action-feedback-panel">
        <div className="section-head">
          <div>
            <span className="overline">FEEDBACK HISTORY</span>
            <h2>反馈与属性贡献历史 <small>{action.feedback.length}</small></h2>
          </div>
          {action.source === 'planned' && (
            <span className="section-note">同一行动跨周追加反馈仅补充增量贡献</span>
          )}
        </div>

        {action.feedback.length === 0 ? (
          <p className="v2-muted">尚未提交过反馈。完成后点击右上角「提交 / 追加反馈」。</p>
        ) : (
          <div className="v2-feedback-history">
            {action.feedback.map(item => (
              <article className="v2-feedback-entry" key={item.id}>
                <header>
                  <strong>
                    完成度 {Math.round(item.assessment.completion * 100)}% · 置信度 {Math.round(item.assessment.confidence * 100)}%
                  </strong>
                  <time>
                    {item.performedOn ?? '—'} · 提交于 {formatDateTimeCn(item.submittedAt, snapshot.timeZone)}
                  </time>
                </header>
                <p>我的反馈：{item.message}</p>
                <p className="v2-agent-eval">Agent 评价：{item.assessment.reply}</p>
                {item.contributions.length > 0 && (
                  <div className="v2-contrib-chips">
                    {item.contributions.map(delta => (
                      <button
                        type="button"
                        key={delta.id}
                        onClick={() =>
                          void session.navigate({
                            view: 'attribute',
                            goalId: delta.goalId,
                            attributeId: delta.attributeId,
                          })
                        }
                      >
                        属性 +{delta.amount}（累计 {delta.cumulativeAmount}）
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
