'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WeeklyReviewView } from './WeeklyReviewView';
import { WeeklyReviewResultView } from './WeeklyReviewResultView';
import { WeeklyReviewDocument } from './WeeklyReviewDocument';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';

export function WeeklyReviewDialog({
  weekStart,
  session,
  snapshot,
  onClose,
  resultOnly,
  onContinue,
}: {
  weekStart: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
  onClose: () => void;
  resultOnly: boolean;
  onContinue: () => void;
}) {
  const [week, setWeek] = useState(weekStart);
  const [documentOpen, setDocumentOpen] = useState(false);

  useEffect(() => {
    setWeek(weekStart);
  }, [session, weekStart]);

  return (
    <>
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>周复盘</DialogTitle>
          <DialogDescription>{resultOnly ? '本周复盘结果。' : '查看本周总结，填写反馈并生成下周规划草稿。'}</DialogDescription>
        </DialogHeader>
        {resultOnly ? (
          <WeeklyReviewResultView weekStart={weekStart} session={session} snapshot={snapshot} onDocument={() => setDocumentOpen(true)} onStart={onContinue} />
        ) : (
          <WeeklyReviewView key={week} weekStart={week} session={session} snapshot={snapshot} onWeekChange={next => { setWeek(next); void session.loadWeeklyReview(next); }} />
        )}
      </DialogContent>
    </Dialog>
    {documentOpen && <WeeklyReviewDocument weekStart={weekStart} session={session} snapshot={snapshot} onClose={() => setDocumentOpen(false)} />}
    </>
  );
}
