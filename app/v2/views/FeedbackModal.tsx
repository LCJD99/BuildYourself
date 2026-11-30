'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogHeader, ResponsiveDialogTitle, ResponsiveDialogDescription, ResponsiveDialogClose } from '@/components/ui/responsive-dialog';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { X } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';

import { useState, type FormEvent } from 'react';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ErrorBanner, GoalBadgeList } from './shared';

export function FeedbackModal({
  actionId,
  actionTitle,
  defaultDate,
  session,
  snapshot,
}: {
  actionId: string | null;
  actionTitle: string | null;
  defaultDate: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [message, setMessage] = useState('');
  const [performedOn, setPerformedOn] = useState(defaultDate);

  const result = snapshot.feedbackResult;
  const isBusy = snapshot.busy.feedback;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim()) return;
    await session.submitActionFeedback({
      message,
      actionId,
      performedOn: performedOn || null,
    });
  }

  return (
    <ResponsiveDialog open onOpenChange={open => { if (!open) session.closeOverlay(); }}>
      <ResponsiveDialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-xl">
        <ResponsiveDialogClose render={<Button variant="ghost" size="icon-sm" className="absolute right-3 top-3" aria-label="关闭" />}><X /></ResponsiveDialogClose>
        <ResponsiveDialogHeader>
          <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">{actionId ? 'PLANNED ACTION FEEDBACK' : 'NATURAL LANGUAGE FEEDBACK'}</span>
          <ResponsiveDialogTitle>{actionId ? `反馈：${actionTitle ?? actionId}` : '告诉 Agent 你完成了什么'}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {actionId
            ? '用自然语言描述本次完成度与过程，Agent 会评估完成度、置信度并计入对应属性增量贡献。'
            : '无需预先选目标。Agent 会自动判断这件事是否对已有目标属性有收益；有收益记为计划外行动，无收益则保留在杂项。'}
        </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="space-y-3">
          <ErrorBanner error={snapshot.feedbackError} />

          {result && (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Status variant={result.kind === 'planned_action' ? 'info' : result.kind === 'unplanned_action' ? 'warning' : 'default'}><StatusIndicator /><StatusLabel>
                  {result.kind === 'planned_action'
                    ? '计划内行动评估'
                    : result.kind === 'unplanned_action'
                      ? '计划外行动（已关联属性）'
                      : '杂项记录（属性进度不变）'}
                </StatusLabel></Status>
                {result.idempotent && <small>幂等重试命中已保存结果</small>}
              </div>
              <p className="rounded-lg bg-muted p-3 text-sm">{result.assessment.reply}</p>
              <div className="flex flex-wrap gap-3 text-xs text-ctp-subtext1">
                <span>完成度：{Math.round(result.assessment.completion * 100)}%</span>
                <span>置信度：{Math.round(result.assessment.confidence * 100)}%</span>
              </div>
              {result.action && (
                <div className="space-y-2">
                  <GoalBadgeList
                    goals={result.action.goals}
                    onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
                  />
                </div>
              )}
              {result.contributions.length > 0 && (
                <ul className="list-inside list-disc text-sm">
                  {result.contributions.map(delta => (
                    <li key={delta.id}>
                      属性贡献 +{delta.amount}（累计 {delta.cumulativeAmount}）
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <form className="space-y-4" onSubmit={event => void handleSubmit(event)}>
          <label className="block space-y-2 text-sm font-medium">
            实际发生日期（默认当前日历日期）
            <Input
              type="date"
              value={performedOn}
              disabled={isBusy}
              onChange={event => setPerformedOn(event.target.value)}
            />
          </label>
          <Textarea
            required
            value={message}
            disabled={isBusy}
            onChange={event => setMessage(event.target.value)}
            placeholder={
              actionId
                ? '例如：完成了提纲和前两段英文演练，后面追问部分明天继续。'
                : '例如：午休时和海外同事聊了 20 分钟需求细节；或者：去超市买了生活用品。'
            }
            autoFocus
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <small className="text-ctp-subtext1">提交携带唯一幂等标识，网络异常可直接重试不重复计分</small>
            <Button type="submit" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" disabled={isBusy || !message.trim()}>
              {isBusy ? '评估保存中…' : snapshot.feedbackError ? '重试提交 →' : '提交反馈 →'}
            </Button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
