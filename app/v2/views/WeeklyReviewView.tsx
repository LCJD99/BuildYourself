'use client';

import { useState, type FormEvent } from 'react';
import { formatWeekRangeCn, shiftWeekStart } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner } from './shared';

export function WeeklyReviewView({
  weekStart,
  session,
  snapshot,
}: {
  weekStart: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [weekFeedback, setWeekFeedback] = useState('');
  const [nextWeekFeedback, setNextWeekFeedback] = useState('');

  const reviewSnapshot = snapshot.weeklyReviews[weekStart] ?? null;
  const review = reviewSnapshot?.review ?? null;
  const isBusy = snapshot.busy.review;

  async function handleSubmitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const w = weekFeedback.trim();
    const n = nextWeekFeedback.trim();
    if (!w || !n) return;
    await session.submitWeeklyReviewFeedback(weekStart, {
      weekFeedback: w,
      nextWeekFeedback: n,
    });
  }

  return (
    <>
      <div className="page-title">
        <span className="overline">WEEKLY REVIEW · {weekStart}</span>
        <div className="v2-title-row">
          <div>
            <h1>周复盘（{formatWeekRangeCn(weekStart)}）</h1>
            <p>先由 Agent 总结该周执行与属性贡献，再提交你对本周与下周的意见，生成可继续微调的下周规划草稿。</p>
          </div>
          <div className="calendar-nav">
            <button
              type="button"
              aria-label="上一周复盘"
              onClick={() => void session.navigate({ view: 'review', weekStart: shiftWeekStart(weekStart, -1) })}
            >
              ‹
            </button>
            <button
              type="button"
              className="v2-nav-today"
              onClick={() => void session.navigate({ view: 'review', weekStart: snapshot.currentWeekStart })}
            >
              本周
            </button>
            <button
              type="button"
              aria-label="下一周复盘"
              onClick={() => void session.navigate({ view: 'review', weekStart: shiftWeekStart(weekStart, 1) })}
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <ErrorBanner error={snapshot.reviewError} />

      <div className="review-steps">
        <div className={!review || review.canSubmitFeedback ? 'current' : ''}>
          <b>1</b>
          <span>本周总结</span>
        </div>
        <i />
        <div className={review?.canSubmitFeedback ? 'current' : ''}>
          <b>2</b>
          <span>反馈意见</span>
        </div>
        <i />
        <div className={review?.status === 'draft_generated' ? 'current' : ''}>
          <b>3</b>
          <span>调整并确认下周规划</span>
        </div>
      </div>

      {!review ? (
        <section className="panel v2-empty">
          <strong>{weekStart} 周尚未生成复盘</strong>
          <p>请先确认该周已有已生效的每周规划，再由 Agent 总结本周行动完成与属性变化。</p>
          <div className="v2-empty-actions">
            <button
              type="button"
              className="primary"
              disabled={isBusy}
              onClick={() => void session.createWeeklyReview(weekStart)}
            >
              {isBusy ? '生成总结中…' : '生成本周总结 →'}
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="panel review-summary">
            <div className="section-head">
              <div>
                <span className="overline">STEP 1 · AGENT SUMMARY</span>
                <h2>本周工作总结</h2>
              </div>
              <span className="review-badge">
                {review.status === 'draft_generated' ? '已生成下周草稿' : '等待你的意见'}
              </span>
            </div>
            <p className="summary-copy">{review.summary}</p>
          </section>

          {review.canSubmitFeedback ? (
            <form className="panel feedback-panel" onSubmit={event => void handleSubmitFeedback(event)}>
              <div className="section-head">
                <div>
                  <span className="overline">STEP 2 · YOUR FEEDBACK</span>
                  <h2>填写本周复盘与下周需求</h2>
                </div>
                <span className="section-note">提交后将延续未完成行动并生成下周规划草稿</span>
              </div>

              <label className="v2-field-label">
                <span>对本周规划与执行的意见</span>
                <textarea
                  required
                  value={weekFeedback}
                  disabled={isBusy}
                  onChange={event => setWeekFeedback(event.target.value)}
                  placeholder="例如：周三临时加班打乱了节奏，但口语核心练习完成了。"
                />
              </label>

              <label className="v2-field-label">
                <span>对下周规划的建议与约束</span>
                <textarea
                  required
                  value={nextWeekFeedback}
                  disabled={isBusy}
                  onChange={event => setNextWeekFeedback(event.target.value)}
                  placeholder="例如：下周周二、周四白天都很忙，请把主要任务排到周一和周五。"
                />
              </label>

              <button type="submit" className="primary" disabled={isBusy || !weekFeedback.trim() || !nextWeekFeedback.trim()}>
                {isBusy ? '生成下周草稿中…' : '提交意见并生成下周草稿 →'}
              </button>
            </form>
          ) : (
            <section className="panel next-week">
              <div className="section-head">
                <div>
                  <span className="overline">STEP 3 · NEXT WEEK DRAFT</span>
                  <h2>已生成下周规划草稿（{review.nextWeekStart}）</h2>
                </div>
                <span className="pending-badge">版本 v{review.revision ?? 1}</span>
              </div>
              <div className="v2-review-opinions">
                <div>
                  <span>本周意见</span>
                  <p>{review.weekFeedback}</p>
                </div>
                <div>
                  <span>下周建议</span>
                  <p>{review.nextWeekFeedback}</p>
                </div>
              </div>
              <div className="confirm-row">
                <p>下周未完成行动已沿用原 actionId 纳入草稿，请前往每周规划视图进一步调整或确认生效。</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: review.nextWeekStart })}
                >
                  前往调整并确认下周规划 →
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
