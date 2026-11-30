'use client';

import { Button } from '@/components/ui/button';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogHeader, ResponsiveDialogTitle, ResponsiveDialogDescription, ResponsiveDialogClose } from '@/components/ui/responsive-dialog';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { X } from 'lucide-react';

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
    <ResponsiveDialog open onOpenChange={open => { if (!open) session.closeOverlay(); }}>
      <ResponsiveDialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-xl">
        <ResponsiveDialogClose render={<Button variant="ghost" size="icon-sm" className="absolute right-3 top-3" aria-label="关闭" />}><X /></ResponsiveDialogClose>
        <ResponsiveDialogHeader>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">MISC RECORD · {feedbackId}</span>
            <ResponsiveDialogTitle>杂项记录详情</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>查看原始反馈和评估结果。</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {!record ? (
          <p className="text-sm text-ctp-subtext1">正在加载杂项记录…</p>
        ) : (
          <div className="space-y-4">
            <Status><StatusIndicator /><StatusLabel>杂项记录</StatusLabel></Status>
            <div className="space-y-2 rounded-lg border p-4 text-sm [&_span]:text-xs [&_span]:text-ctp-subtext1">
              <span>原始反馈（发生日期：{record.performedOn ?? '—'}）</span>
              <p>{record.message}</p>
            </div>
            <div className="space-y-2 rounded-lg border p-4 text-sm [&_span]:text-xs [&_span]:text-ctp-subtext1">
              <span>Agent 评估结果（提交于 {formatDateTimeCn(record.submittedAt, snapshot.timeZone)}）</span>
              <p>{record.assessment.reply}</p>
            </div>
            <p className="text-sm text-ctp-subtext1">杂项记录保留原始反馈与评估依据，但不会增加任何长期目标属性的进度。</p>
          </div>
        )}

        <footer className="flex justify-end">
          <Button type="button" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" onClick={() => session.closeOverlay()}>
            关闭
          </Button>
        </footer>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
