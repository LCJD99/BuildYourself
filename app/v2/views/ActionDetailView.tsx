'use client';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Stat, StatLabel, StatValue } from '@/components/ui/stat';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';

import { Timeline, TimelineItem, TimelineDot, TimelineConnector, TimelineContent } from '@/components/ui/timeline';
import { formatDateTimeCn } from '../domain/calendar';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { formatCompletionPercent, formatContribution, GoalBadgeList, ProgressBar, sourceLabel } from './shared';

export function ActionDetailView({
  actionId,
  session,
  snapshot,
}: {
  actionId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const action = snapshot.actionDetails[actionId] ?? null;

  if (!action) {
    return (
      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <strong>正在加载行动详情…</strong>
      </Card>
    );
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ACTION DETAIL · {action.actionId}</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>{action.title}</h1>
            {action.description && <p>{action.description}</p>}
          </div>
          {action.source === 'planned' && (
            <Button
              type="button"
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50"
              onClick={() =>
                session.openFeedbackModal({
                  actionId: action.actionId,
                  actionTitle: action.title,
                  defaultDate: snapshot.today,
                })
              }
            >
              提交 / 追加反馈 →
            </Button>
          )}
        </div>
      </div>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ACTION RECORD</span>
            <h2>多目标归属与执行记录</h2>
          </div>
          <Status variant={action.completion === null ? 'default' : action.completion >= 1 ? 'success' : 'info'}><StatusIndicator /><StatusLabel>{formatCompletionPercent(action.completion)}</StatusLabel></Status>
        </div>

        <ProgressBar value={(action.completion ?? 0) * 100} />

        <div className="grid gap-4 py-5 sm:grid-cols-2 lg:grid-cols-3 [&_span]:block [&_span]:text-xs [&_span]:text-ctp-subtext1 [&_strong]:block [&_strong]:text-sm">
          <Stat><StatLabel>行动来源</StatLabel><StatValue className="text-base">{sourceLabel(action.source)}</StatValue></Stat>
          <div>
            <span>安排日期</span>
            <strong>{action.scheduledDate ?? '计划外'}</strong>
          </div>
          <div>
            <span>实际发生日期</span>
            <strong>{action.performedOn ?? '尚未记录'}</strong>
          </div>
          <div>
            <span>当前完成度</span>
            <strong>{formatCompletionPercent(action.completion)}</strong>
          </div>
          <div>
            <span>跨周延续周次</span>
            <strong>{action.weekStarts.length ? action.weekStarts.join(' · ') : '单次 / 计划外'}</strong>
          </div>
        </div>

        <div className="space-y-3 border-t pt-4 text-sm">
          <span>关联长期目标与属性（可点击跳转）</span>
          <GoalBadgeList
            goals={action.goals}
            onSelectGoal={goalId => void session.navigate({ view: 'goal', goalId })}
          />
        </div>
      </Card>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">FEEDBACK HISTORY</span>
            <h2>反馈与属性贡献历史 <small>{action.feedback.length}</small></h2>
          </div>
          {action.source === 'planned' && (
            <span className="text-xs text-ctp-subtext1">同一行动跨周追加反馈仅补充增量贡献</span>
          )}
        </div>

        {action.feedback.length === 0 ? (
          <p className="text-sm text-ctp-subtext1">尚未提交过反馈。完成后点击右上角「提交 / 追加反馈」。</p>
        ) : (
          <Timeline className="space-y-4">
            {action.feedback.map(item => (
              <TimelineItem key={item.id}><TimelineDot /><TimelineConnector /><TimelineContent><Card className="space-y-3 rounded-lg border p-4 text-sm [&_header]:flex [&_header]:flex-wrap [&_header]:justify-between [&_time]:text-xs [&_time]:text-ctp-subtext1">
                <header>
                  <strong>
                    完成度 {Math.round(item.assessment.completion * 100)}% · 置信度 {Math.round(item.assessment.confidence * 100)}%
                  </strong>
                  <time>
                    {item.performedOn ?? '—'} · 提交于 {formatDateTimeCn(item.submittedAt, snapshot.timeZone)}
                  </time>
                </header>
                <p>我的反馈：{item.message}</p>
                <p className="rounded-lg bg-muted p-3 text-sm">Agent 评价：{item.assessment.reply}</p>
                {item.contributions.length > 0 && (
                  <div className="flex flex-wrap gap-2 [&_button]:rounded-md [&_button]:border [&_button]:px-2 [&_button]:py-1 [&_button]:text-xs">
                    {item.contributions.map(delta => (
                      <Button
                        type="button"
                        key={delta.id}
                        onClick={() =>
                          void session.navigate({
                            view: 'attribute',
                            goalId: delta.goalId,
                            attributeId: delta.attributeId,
                          })
                        }
                      >
                        属性 +{formatContribution(delta.amount)}（累计 {formatContribution(delta.cumulativeAmount)}）
                      </Button>
                    ))}
                  </div>
                )}
              </Card></TimelineContent></TimelineItem>
            ))}
          </Timeline>
        )}
      </Card>
    </>
  );
}
