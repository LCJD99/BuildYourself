'use client';

import { Fragment, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';

import {
  buildMonthGrid,
  formatDateCn,
  formatMonthCn,
  monthOfDate,
  shiftMonth,
} from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, sourceLabel } from './shared';
import { WeeklyReviewResultView } from './WeeklyReviewResultView';
import { WeeklyReviewDocument } from './WeeklyReviewDocument';

export function CalendarView({
  month,
  date,
  session,
  snapshot,
}: {
  month: string;
  date: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const monthData = snapshot.calendarMonths[month];
  const dayData = snapshot.calendarDays[date];
  const activeDateSet = new Set(monthData?.dates ?? []);
  const weeks = buildMonthGrid(month);
  const actions = dayData?.actions ?? [];
  const [dayOpen, setDayOpen] = useState(false);
  const [reviewWeek, setReviewWeek] = useState<string | null>(null);
  const [documentWeek, setDocumentWeek] = useState<string | null>(null);
  const visibleWeeks = weeks.filter(week => week.some(cell => cell.inMonth));
  const visibleWeekStarts = new Set(visibleWeeks.map(week => week[0].date));

  useEffect(() => {
    for (const weekStart of visibleWeekStarts) void session.loadWeeklyReview(weekStart);
  }, [session, month]);

  function switchMonth(delta: number) {
    const nextMonth = shiftMonth(month, delta);
    const nextDate = nextMonth === monthOfDate(snapshot.today) ? snapshot.today : `${nextMonth}-01`;
    void session.navigate({ view: 'calendar', month: nextMonth, date: nextDate });
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">CALENDAR · {snapshot.timeZone}</span>
        <h1>进度日历</h1>
      </div>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2>{formatMonthCn(month)}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1 [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-sm [&_button:hover]:bg-accent">
            <Button type="button" aria-label="上个月" onClick={() => switchMonth(-1)}>
              ‹
            </Button>
            <Button
              type="button"
              className=""
              onClick={() =>
                void session.navigate({
                  view: 'calendar',
                  month: monthOfDate(snapshot.today),
                  date: snapshot.today,
                })
              }
            >
              今天
            </Button>
            <Button type="button" aria-label="下个月" onClick={() => switchMonth(1)}>
              ›
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-8 text-center text-xs text-ctp-subtext1">
          {['一', '二', '三', '四', '五', '六', '日', '周复盘'].map(label => <span key={label}>{label}</span>)}
        </div>
        <div className="grid grid-cols-8 overflow-hidden rounded-lg border">
          {visibleWeeks.map(week => <Fragment key={`${week[0].date}-${week[6].date}`}>
            {week.map(cell => {
              const hasActivity = activeDateSet.has(cell.date);
              return <Button type="button" key={cell.date} variant="ghost"
                className={['relative flex h-16 min-w-0 flex-col items-start justify-start rounded-none border-b border-r p-2 text-left sm:h-24', cell.inMonth ? 'text-foreground' : 'text-ctp-subtext1/50', cell.date === date ? 'bg-ctp-crust ring-2 ring-inset ring-ctp-mauve' : '', hasActivity ? 'font-semibold' : '', cell.date === snapshot.today ? 'decoration-ctp-mauve decoration-2 underline underline-offset-4' : ''].filter(Boolean).join(' ')}
                onClick={() => { void session.navigate({ view: 'calendar', month: monthOfDate(cell.date), date: cell.date }); setDayOpen(true); }}>
                <span className="flex w-full items-start justify-between gap-1"><b>{cell.day}</b>{hasActivity && <span aria-label="有行动" className="mt-1.5 size-1.5 rounded-full bg-ctp-mauve" />}</span>
                {hasActivity && <small className="mt-1 text-[10px] font-normal text-ctp-subtext1">有安排</small>}
              </Button>;
            })}
            <Button type="button" variant="ghost" className="h-16 min-w-0 items-center justify-center rounded-none border-b border-l bg-ctp-blue/5 p-2 text-xs text-ctp-blue hover:bg-ctp-blue/10 sm:h-24" onClick={() => setReviewWeek(week[0].date)}>周复盘</Button>
          </Fragment>)}
        </div>

        <Dialog open={dayOpen} onOpenChange={setDayOpen}>
          <DialogContent showCloseButton={false} className="max-h-[85dvh] overflow-y-auto p-5 sm:max-w-lg">
            <DialogHeader className="border-b pb-4">
              <DialogTitle className="text-xl">{formatDateCn(date)}</DialogTitle>
            </DialogHeader>
            <div className="divide-y">
              {actions.length === 0 ? (
                <div className="py-8 text-center text-sm text-ctp-subtext1">这一天暂无安排或记录</div>
              ) : actions.map(action => (
                <div key={action.actionId} className="space-y-2 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <button type="button" className="text-left font-semibold hover:underline" onClick={() => { setDayOpen(false); void session.navigate({ view: 'action', actionId: action.actionId }); }}>{action.title}</button>
                    <span className="shrink-0 text-xs text-ctp-subtext1">{formatCompletionPercent(action.completion)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ctp-subtext1">
                    <span>{sourceLabel(action.source)}</span>
                    {action.goals.map(goal => <span key={goal.id}>· {goal.title}</span>)}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={() => setDayOpen(false)}>关闭</Button>
              <Button type="button" onClick={() => { setDayOpen(false); session.openFeedbackModal({ defaultDate: date }); }}><Plus />补报事情</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={reviewWeek !== null} onOpenChange={open => { if (!open) setReviewWeek(null); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-2xl">
            <DialogHeader><DialogTitle>周复盘</DialogTitle><DialogDescription>查看本周总结与反馈结果。</DialogDescription></DialogHeader>
            {reviewWeek && <WeeklyReviewResultView weekStart={reviewWeek} session={session} snapshot={snapshot} onDocument={() => { setDocumentWeek(reviewWeek); }} onStart={() => { setReviewWeek(null); void session.navigate({ view: 'weekly-plan', weekStart: reviewWeek }); }} />}
          </DialogContent>
        </Dialog>
        {documentWeek && <WeeklyReviewDocument weekStart={documentWeek} session={session} snapshot={snapshot} onClose={() => setDocumentWeek(null)} />}
      </Card>
    </>
  );
}
