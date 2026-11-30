'use client';

import { formatDateTimeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';

export function MiscModal({
  feedbackId,
  session,
  snapshot,
}: {
  feedbackId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const record = snapshot.feedbackRecords[feedbackId] ?? null;

  return (
    <div className="feedback-backdrop" onClick={() => session.closeOverlay()}>
      <section className="extra-action-modal" onClick={event => event.stopPropagation()}>
        <header>
          <div>
            <span className="overline">MISC RECORD · {feedbackId}</span>
            <h2>杂项记录详情</h2>
          </div>
          <button type="button" className="extra-action-close" aria-label="关闭" onClick={() => session.closeOverlay()}>
            ×
          </button>
        </header>

        {!record ? (
          <p className="v2-muted">正在加载杂项记录…</p>
        ) : (
          <div className="v2-misc-detail-body">
            <div className="action-feedback-block">
              <span>原始反馈（发生日期：{record.performedOn ?? '—'}）</span>
              <p>{record.message}</p>
            </div>
            <div className="action-feedback-block agent-feedback-block">
              <span>Agent 评估结果（提交于 {formatDateTimeCn(record.submittedAt, snapshot.timeZone)}）</span>
              <p>{record.assessment.reply}</p>
            </div>
            <p className="extra-action-agent-note">杂项记录保留原始反馈与评估依据，但不会增加任何长期目标属性的进度。</p>
          </div>
        )}

        <footer>
          <button type="button" className="primary" onClick={() => session.closeOverlay()}>
            关闭
          </button>
        </footer>
      </section>
    </div>
  );
}
