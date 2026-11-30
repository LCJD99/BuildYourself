'use client';

import { formatDateTimeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function AttributeDetailView({
  goalId,
  attributeId,
  session,
  snapshot,
}: {
  goalId: string;
  attributeId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const goal = snapshot.goalDetails[goalId] ?? snapshot.goals.find(item => item.id === goalId) ?? null;
  const attribute = goal?.attributes.find(item => item.id === attributeId) ?? null;
  const records = snapshot.attributeContributions[`${goalId}:${attributeId}`] ?? [];

  if (!goal || !attribute) {
    return (
      <section className="panel v2-empty">
        <strong>正在加载属性信息…</strong>
      </section>
    );
  }

  return (
    <>
      <div className="page-title attribute-detail-title">
        <span className="overline">GOAL ATTRIBUTE</span>
        <h1>{attribute.name}</h1>
        <p>{attribute.description}</p>
      </div>

      <section className="panel attribute-detail-overview">
        <div className="attribute-detail-head">
          <div>
            <span className="overline">ATTRIBUTE PROGRESS</span>
            <h2>{attribute.name}</h2>
            <p>所属长期目标：{goal.title}</p>
          </div>
          <strong>{Math.round(attribute.progress)}</strong>
        </div>
        <ProgressBar value={attribute.progress} />
        <div className="attribute-metrics">
          <div>
            <span>当前累计进度</span>
            <strong>{Math.round(attribute.progress * 10) / 10}</strong>
            <small>由以下行动贡献累计</small>
          </div>
          <div>
            <span>贡献记录数</span>
            <strong>{records.length}</strong>
            <small>含计划内与有收益计划外</small>
          </div>
          <div>
            <span>关联行动数</span>
            <strong>{new Set(records.map(item => item.actionId)).size}</strong>
            <small>跨周延续沿用同一 actionId</small>
          </div>
        </div>
      </section>

      <section className="panel attribute-actions-page">
        <div className="section-head">
          <div>
            <span className="overline">ATTRIBUTE CONTRIBUTIONS</span>
            <h2>贡献追溯明细</h2>
          </div>
          <span className="section-note">点击任意记录查看完整行动详情</span>
        </div>

        {records.length === 0 ? (
          <p className="v2-muted">尚无计入该属性的贡献记录。完成相关行动并提交自然语言反馈后，贡献会显示在这里。</p>
        ) : (
          <div className="attribute-action-list">
            {records.map(record => (
              <button
                type="button"
                className="attribute-action-item"
                key={record.id}
                onClick={() => void session.navigate({ view: 'action', actionId: record.actionId })}
              >
                <span className="trace-dot done" />
                <div>
                  <strong>
                    +{record.amount}（累计 {record.cumulativeAmount}）· 完成度 {Math.round(record.assessment.completion * 100)}% · 置信度 {Math.round(record.assessment.confidence * 100)}%
                  </strong>
                  <small>
                    {record.performedOn ?? '—'} · 提交于 {formatDateTimeCn(record.submittedAt, snapshot.timeZone)}
                  </small>
                  <p>反馈：{record.message}</p>
                  <p>Agent 评价：{record.assessment.reply}</p>
                </div>
                <em>查看行动 <span>→</span></em>
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
