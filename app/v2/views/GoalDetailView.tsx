'use client';

import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function GoalDetailView({
  goalId,
  session,
  snapshot,
}: {
  goalId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const goal = snapshot.goalDetails[goalId] ?? snapshot.goals.find(item => item.id === goalId) ?? null;

  if (!goal) {
    return (
      <section className="panel v2-empty">
        <strong>正在加载或找不到该长期目标</strong>
        <button type="button" className="secondary-btn" onClick={() => void session.navigate({ view: 'goals' })}>
          返回目标总览
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="page-title">
        <span className="overline">LONG-TERM GOAL</span>
        <div className="v2-title-row">
          <div>
            <h1>{goal.title}</h1>
            <p>{goal.description}</p>
          </div>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: snapshot.currentWeekStart })}
          >
            查看本周规划 →
          </button>
        </div>
        <div className="goal-meta">
          <span>原始意图：{goal.sourceIntent}</span>
          {goal.constraints.items.map(item => (
            <span key={item}>约束：{item}</span>
          ))}
        </div>
      </div>

      <section className="panel">
        <div className="section-head">
          <div>
            <span className="overline">GOAL ATTRIBUTES</span>
            <h2>目标属性与进度 <small>{goal.attributes.length}</small></h2>
          </div>
          <span className="section-note">点击属性追溯关联行动与每笔贡献记录</span>
        </div>

        <div className="attribute-grid">
          {goal.attributes.map(attr => (
            <button
              type="button"
              className="attribute-card"
              key={attr.id}
              onClick={() => void session.navigate({ view: 'attribute', goalId: goal.id, attributeId: attr.id })}
            >
              <div className="attribute-top">
                <span>{attr.name}</span>
                <strong>{Math.round(attr.progress)}</strong>
              </div>
              <ProgressBar value={attr.progress} />
              <p>{attr.description}</p>
              <span className="attribute-card-link">追溯贡献来源 <span>→</span></span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
