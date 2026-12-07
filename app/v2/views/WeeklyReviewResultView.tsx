'use client';

import { CalendarCheck2, ChevronDown, MessageSquareText, NotebookPen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { formatWeekRangeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';

export function WeeklyReviewResultView({
  weekStart,
  session,
  snapshot,
  onStart,
  onDocument,
}: {
  weekStart: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
  onStart?: () => void;
  onDocument?: () => void;
}) {
  const review = snapshot.weeklyReviews[weekStart]?.review ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ctp-blue/10 text-ctp-blue"><CalendarCheck2 className="size-5" /></span>
        <div className="min-w-0">
          <strong className="block">{formatWeekRangeCn(weekStart)}</strong>
          <span className="text-xs text-ctp-subtext1">本周执行、反馈与下周安排</span>
        </div>
        <Status variant={review ? (review.status === 'draft_generated' ? 'success' : 'warning') : 'default'}>
          <StatusIndicator />
          <StatusLabel>{review ? (review.status === 'draft_generated' ? '复盘完成' : '待填写反馈') : '尚未复盘'}</StatusLabel>
        </Status>
      </div>

      {review ? (
        <>
          <Card className="rounded-lg border p-4">
            <details className="group/summary">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <NotebookPen className="size-4 text-ctp-mauve" />
                <span className="flex-1">本周总结</span>
                <ChevronDown className="size-4 text-ctp-subtext1 transition-transform group-open/summary:rotate-180" />
              </summary>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7">{review.summary}</p>
            </details>
          </Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
              <h3 className="flex items-center gap-1.5 font-medium"><MessageSquareText className="size-4 text-ctp-subtext1" />本周意见</h3>
              <p className="whitespace-pre-wrap text-ctp-subtext1">{review.weekFeedback || '未填写'}</p>
            </Card>
            <Card className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
              <h3 className="flex items-center gap-1.5 font-medium"><MessageSquareText className="size-4 text-ctp-subtext1" />下周建议</h3>
              <p className="whitespace-pre-wrap text-ctp-subtext1">{review.nextWeekFeedback || '未填写'}</p>
            </Card>
          </div>
          {review.status === 'draft_generated' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ctp-green/30 bg-ctp-green/5 p-4 text-sm">
              <span>下周规划草稿 v{review.revision} 已生成</span>
              <Button type="button" onClick={() => void session.navigate({ view: 'weekly-plan', weekStart: review.nextWeekStart })}>查看下周规划 →</Button>
            </div>
          )}
        </>
      ) : null}

      {(onStart || onDocument) && <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        {onDocument && <Button type="button" variant="outline" size="sm" onClick={onDocument} disabled={!review}>查看 HTML 文档</Button>}
        {onStart && <Button type="button" variant={review?.status === 'draft_generated' ? 'outline' : 'default'} onClick={onStart}>
          {onDocument ? '复盘详情' : review ? (review.status === 'draft_generated' ? '查看复盘结果' : '继续填写反馈') : '开始本周复盘 →'}
        </Button>}
      </div>}
    </div>
  );
}
