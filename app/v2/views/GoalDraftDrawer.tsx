'use client';

import { useState, type FormEvent } from 'react';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner, generationStatusLabel } from './shared';

export function GoalDraftDrawer({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [input, setInput] = useState('');
  const draftSnap = snapshot.activeDraft;
  const draft = draftSnap?.draft ?? null;
  const validation = draftSnap?.validation ?? null;
  const recovery = snapshot.goalConfirmRecovery;
  const isBusy = snapshot.busy.draft || snapshot.busy.confirmGoal;

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput('');
    await session.submitGoalDraftInput(trimmed);
  }

  return (
    <div className="agent-backdrop" onClick={() => session.closeOverlay()}>
      <section className="agent-drawer agent-drawer-global" onClick={event => event.stopPropagation()}>
        <header>
          <div>
            <span className="agent-orb">✦</span>
            <span>
              <strong>长期目标澄清</strong>
              <small>{draft ? `草稿 v${draft.revision} · 刷新可自动恢复` : '输入想法，Agent 会多轮澄清约束与属性'}</small>
            </span>
          </div>
          <button type="button" aria-label="关闭" onClick={() => session.closeOverlay()}>
            ×
          </button>
        </header>

        <div className="v2-drawer-scroll">
          <ErrorBanner error={snapshot.draftError} />

          {snapshot.draftConflictNotice && (
            <div className="v2-alert v2-alert-conflict" role="status">
              <strong>{snapshot.draftConflictNotice}</strong>
            </div>
          )}

          {recovery && (
            <div className="v2-alert v2-alert-conflict">
              <strong>
                长期目标已启用，首周规划状态：{generationStatusLabel(recovery.generation.status)}
              </strong>
              {recovery.generation.error && <p>{recovery.generation.error}</p>}
              {recovery.generation.status === 'failed' && (
                <button
                  type="button"
                  className="primary"
                  disabled={snapshot.busy.confirmGoal}
                  onClick={() => void session.retryGoalWeeklyPlan(recovery.goalId, recovery.weekStart)}
                >
                  重试生成首周规划 →
                </button>
              )}
            </div>
          )}

          {!draft ? (
            <div className="v2-draft-intro">
              <p>用一句自然语言描述你想要推进的长期目标，Agent 会帮你梳理目标描述、关键约束与评估属性。</p>
              <div className="agent-chips">
                <button type="button" onClick={() => setInput('我想学英语，希望 3 个月后能在项目会上独立用英文汇报，工作日每天最多 30 分钟。')}>
                  英语项目汇报
                </button>
                <button type="button" onClick={() => setInput('我想提升有氧和基础力量，每周锻炼三次。')}>
                  八周体能提升
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="v2-draft-preview">
                <div className="v2-draft-preview-head">
                  <strong>{draft.title || '待命名目标'}</strong>
                  <span>{validation?.ready ? '可确认启用' : '待澄清'}</span>
                </div>
                {draft.description && <p>{draft.description}</p>}
                <div className="v2-draft-section">
                  <span>约束（{draft.constraints.status === 'confirmed' ? '已确认' : '待澄清'}）</span>
                  <p>{draft.constraints.items.length ? draft.constraints.items.join('；') : '尚未明确约束'}</p>
                </div>
                <div className="v2-draft-section">
                  <span>候选目标属性</span>
                  <ul>
                    {draft.attributes.map(attr => (
                      <li key={attr.id ?? attr.name}>
                        <b>{attr.name}</b>：{attr.description}
                      </li>
                    ))}
                  </ul>
                </div>
                {validation && !validation.ready && validation.issues.length > 0 && (
                  <div className="v2-draft-issues">
                    <span>确认前仍需处理：</span>
                    <ul>
                      {validation.issues.map(issue => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="messages">
                {draft.transcript.map((item, index) => (
                  <article className={item.role === 'assistant' ? 'agent' : 'user'} key={`${item.createdAt}-${index}`}>
                    <span>{item.role === 'assistant' ? 'Agent' : '你'}</span>
                    <p>{item.message}</p>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>

        <form onSubmit={event => void handleSend(event)}>
          <textarea
            value={input}
            disabled={isBusy}
            onChange={event => setInput(event.target.value)}
            placeholder={draft ? '回答 Agent 的追问，或说明要修改的目标条件…' : '描述你想达成的长期目标…'}
          />
          <div className="agent-form-actions">
            {draft && (
              <button
                type="button"
                className="secondary-btn"
                disabled={isBusy || !validation?.ready}
                onClick={() => void session.confirmActiveGoalDraft()}
              >
                {snapshot.busy.confirmGoal ? '启用中…' : `确认并启用（v${draft.revision}）`}
              </button>
            )}
            <button type="submit" className="primary" disabled={isBusy || !input.trim()}>
              {snapshot.busy.draft ? '处理中…' : '发送 →'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
