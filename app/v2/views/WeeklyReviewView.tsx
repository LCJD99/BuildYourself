'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';

import { useState, type FormEvent } from 'react';
import { Stepper, StepperList, StepperItem, StepperIndicator, StepperTitle, StepperSeparator } from '@/components/ui/stepper';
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
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">WEEKLY REVIEW · {weekStart}</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>周复盘（{formatWeekRangeCn(weekStart)}）</h1>
            <p>先由 Agent 总结该周执行与属性贡献，再提交你对本周与下周的意见，生成可继续微调的下周规划草稿。</p>
          </div>
          <div className="flex shrink-0 items-center gap-1 [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-sm [&_button:hover]:bg-accent">
            <Button variant="outline"
              type="button"
              aria-label="上一周复盘"
              onClick={() => void session.navigate({ view: 'review', weekStart: shiftWeekStart(weekStart, -1) })}
            >
              ‹
            </Button>
            <Button
              type="button"
              className=""
              onClick={() => void session.navigate({ view: 'review', weekStart: snapshot.currentWeekStart })}
            >
              本周
            </Button>
            <Button variant="outline"
              type="button"
              aria-label="下一周复盘"
              onClick={() => void session.navigate({ view: 'review', weekStart: shiftWeekStart(weekStart, 1) })}
            >
              ›
            </Button>
          </div>
        </div>
      </div>

      <ErrorBanner error={snapshot.reviewError} />

      <Stepper value={!review ? "summary" : review.status === "draft_generated" ? "plan" : "feedback"} nonInteractive>
        <StepperList className="flex w-full items-center gap-2 text-sm">
          {[["summary", "本周总结"], ["feedback", "反馈意见"], ["plan", "调整并确认下周规划"]].map(([value, title]) => (
            <StepperItem key={value} value={value}>
              <StepperIndicator /> <StepperTitle>{title}</StepperTitle><StepperSeparator />
            </StepperItem>
          ))}
        </StepperList>
      </Stepper>

      {!review ? (
        <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
          <strong>{weekStart} 周尚未生成复盘</strong>
          <p>请先确认该周已有已生效的每周规划，再由 Agent 总结本周行动完成与属性变化。</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              type="button"
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
              disabled={isBusy}
              onClick={() => void session.createWeeklyReview(weekStart)}
            >
              {isBusy ? '生成总结中…' : '生成本周总结 →'}
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
              <div>
                <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">STEP 1 · AGENT SUMMARY</span>
                <h2>本周工作总结</h2>
              </div>
              <Status variant={review.status === 'draft_generated' ? 'success' : 'warning'}><StatusIndicator /><StatusLabel>
                {review.status === 'draft_generated' ? '已生成下周草稿' : '等待你的意见'}
              </StatusLabel></Status>
            </div>
            <p className="text-sm leading-7">{review.summary}</p>
          </Card>

          {review.canSubmitFeedback ? (
            <form className="space-y-4 rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6" onSubmit={event => void handleSubmitFeedback(event)}>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
                <div>
                  <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">STEP 2 · YOUR FEEDBACK</span>
                  <h2>填写本周复盘与下周需求</h2>
                </div>
                <span className="text-xs text-ctp-subtext1">提交后将延续未完成行动并生成下周规划草稿</span>
              </div>

              <label className="block space-y-2 text-sm font-medium [&_textarea]:w-full">
                <span>对本周规划与执行的意见</span>
                <Textarea
                  required
                  value={weekFeedback}
                  disabled={isBusy}
                  onChange={event => setWeekFeedback(event.target.value)}
                  placeholder="例如：周三临时加班打乱了节奏，但口语核心练习完成了。"
                />
              </label>

              <label className="block space-y-2 text-sm font-medium [&_textarea]:w-full">
                <span>对下周规划的建议与约束</span>
                <Textarea
                  required
                  value={nextWeekFeedback}
                  disabled={isBusy}
                  onChange={event => setNextWeekFeedback(event.target.value)}
                  placeholder="例如：下周周二、周四白天都很忙，请把主要任务排到周一和周五。"
                />
              </label>

              <Button type="submit" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" disabled={isBusy || !weekFeedback.trim() || !nextWeekFeedback.trim()}>
                {isBusy ? '生成下周草稿中…' : '提交意见并生成下周草稿 →'}
              </Button>
            </form>
          ) : (
            <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6 next-week">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
                <div>
                  <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">STEP 3 · NEXT WEEK DRAFT</span>
                  <h2>已生成下周规划草稿（{review.nextWeekStart}）</h2>
                </div>
                <span className="rounded-full border px-3 py-1 text-xs">版本 v{review.revision}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 [&_div]:rounded-lg [&_div]:bg-muted [&_div]:p-4">
                <div>
                  <span>本周意见</span>
                  <p>{review.weekFeedback}</p>
                </div>
                <div>
                  <span>下周建议</span>
                  <p>{review.nextWeekFeedback}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-ctp-subtext1">
                <p>下周未完成行动已沿用原 actionId 纳入草稿，请前往每周规划视图进一步调整或确认生效。</p>
                <Button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
                  onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: review.nextWeekStart })}
                >
                  前往调整并确认下周规划 →
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
