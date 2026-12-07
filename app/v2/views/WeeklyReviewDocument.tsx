'use client';

import { Download, Printer } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatWeekRangeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { buildWeeklyReviewHtml as buildDocument } from '../../../lib/weekly-review-document';

export function buildWeeklyReviewHtml(weekStart: string, snapshot: WorkspaceSnapshot) {
  return buildDocument(weekStart, snapshot.weeklyReviews[weekStart], snapshot.weeklyPlans);
}

export function WeeklyReviewDocument({ weekStart, session, snapshot, onClose }: {
  weekStart: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
  onClose: () => void;
}) {
  const review = snapshot.weeklyReviews[weekStart]?.review ?? null;
  const nextPlan = snapshot.weeklyReviews[weekStart]?.nextWeekPlan ?? snapshot.weeklyPlans[review?.nextWeekStart ?? ''] ?? null;
  const actions = nextPlan?.draft?.actions ?? nextPlan?.activePlan?.actions ?? [];

  function download() {
    const html = buildWeeklyReviewHtml(weekStart, snapshot);
    if (!html) return;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `周复盘-${weekStart}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printDocument() {
    const html = buildWeeklyReviewHtml(weekStart, snapshot);
    if (!html) return;
    const frame = document.createElement('iframe');
    frame.title = '周复盘打印文档';
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    };
    frame.srcdoc = html;
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-0 sm:max-w-4xl">
        <DialogHeader className="border-b p-5 pr-12">
          <DialogTitle>周复盘 HTML 文档</DialogTitle>
          <DialogDescription>{formatWeekRangeCn(weekStart)} · 可下载为 HTML，或打印保存为 PDF。</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2 border-b bg-muted/30 px-5 py-3">
          <Button variant="outline" size="sm" onClick={download}><Download />下载 HTML</Button>
          <Button size="sm" onClick={printDocument}><Printer />打印 / 保存 PDF</Button>
        </div>
        <article className="space-y-6 bg-white p-6 text-sm sm:p-8">
          <header>
            <span className="text-xs font-semibold tracking-widest text-ctp-mauve">WEEKLY REVIEW REPORT</span>
            <h2 className="mt-2 text-2xl font-semibold">周复盘报告</h2>
            <p className="mt-1 text-ctp-subtext1">{formatWeekRangeCn(weekStart)} · {review?.status === 'draft_generated' ? '复盘完成' : '等待反馈'}</p>
          </header>
          <section className="space-y-3 border-t pt-5">
            <h3 className="font-semibold">本周总结</h3>
            <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-4 leading-7">{review?.summary ?? '尚未生成复盘总结。'}</p>
          </section>
          <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
            <section className="space-y-2"><h3 className="font-semibold">本周反馈</h3><p className="whitespace-pre-wrap text-ctp-subtext1">{review?.weekFeedback || '未填写'}</p></section>
            <section className="space-y-2"><h3 className="font-semibold">下周建议</h3><p className="whitespace-pre-wrap text-ctp-subtext1">{review?.nextWeekFeedback || '未填写'}</p></section>
          </div>
          <section className="space-y-3 border-t pt-5">
            <h3 className="font-semibold">下周行动安排{review?.revision ? ` · 草稿 v${review.revision}` : ''}</h3>
            {actions.length ? actions.map(action => (
              <div key={action.actionId} className="rounded-lg border p-3">
                <div className="flex flex-wrap justify-between gap-2"><strong>{action.title}</strong><span className="text-xs text-ctp-subtext1">{action.scheduledDate}</span></div>
                {action.description && <p className="mt-1 text-xs leading-6 text-ctp-subtext1">{action.description}</p>}
                <p className="mt-2 text-xs text-ctp-subtext1">{action.goals.map(goal => goal.title).join('、') || '未关联目标'}</p>
              </div>
            )) : <p className="text-ctp-subtext1">尚未生成下周行动。</p>}
          </section>
          <footer className="border-t pt-4 text-xs text-ctp-subtext1">由 BuildYourself 根据已保存的复盘与规划数据生成</footer>
        </article>
      </DialogContent>
    </Dialog>
  );
}
