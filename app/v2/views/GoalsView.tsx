'use client';

import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function GoalsView({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  return (
    <>
      <div className="page-title">
        <span className="overline">ENABLED GOALS</span>
        <div className="v2-title-row">
          <div>
            <h1>长期目标总览</h1>
            <p>所有目标都经过多轮澄清与确认后才启用；每个目标由多个独立评估的目标属性组成，进度只能来自行动反馈后的属性贡献。</p>
          </div>
          <button type="button" className="primary" onClick={() => session.startNewGoalDraft()}>
            ＋ 新建长期目标
          </button>
        </div>
      </div>

      {snapshot.goals.length === 0 ? (
        <section className="panel v2-empty">
          <strong>还没有已启用的长期目标</strong>
          <p>点击右上角「新建长期目标」，用自然语言描述你想推进的方向。</p>
          <div className="v2-empty-actions">
            <button type="button" className="primary" onClick={() => session.startNewGoalDraft()}>
              ＋ 澄清第一个长期目标
            </button>
          </div>
        </section>
      ) : (
        <div className="goal-overview-grid">
          {snapshot.goals.map(goal => {
            const avgProgress = goal.attributes.length
              ? goal.attributes.reduce((sum, attr) => sum + attr.progress, 0) / goal.attributes.length
              : 0;
            return (
              <button
                type="button"
                className="goal-overview-card"
                key={goal.id}
                onClick={() => void session.navigate({ view: 'goal', goalId: goal.id })}
              >
                <div className="goal-overview-head">
                  <span>
                    <strong>{goal.title}</strong>
                    <small>{goal.description}</small>
                  </span>
                  <b>{goal.attributes.length} 个属性</b>
                </div>
                <ProgressBar value={avgProgress} />
                <div className="goal-overview-attrs">
                  {goal.attributes.map(attr => (
                    <span key={attr.id}>
                      {attr.name} · {Math.round(attr.progress)}
                    </span>
                  ))}
                </div>
                <div className="goal-overview-foot">
                  <span>
                    约束：{goal.constraints.items.length ? goal.constraints.items.join('；') : '已确认无额外限制'}
                  </span>
                  <em>查看详情 →</em>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
