'use client';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { Card } from '@/components/ui/card';

import { CircularProgressCombined } from '@/components/ui/circular-progress';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function GoalsView({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ENABLED GOALS</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>长期目标总览</h1>
            <p>所有目标都经过多轮澄清与确认后才启用；每个目标由多个独立评估的目标属性组成，进度只能来自行动反馈后的属性贡献。</p>
          </div>
          <Button type="button" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" onClick={() => session.startNewGoalDraft()}>
            ＋ 新建长期目标
          </Button>
        </div>
      </div>

      {snapshot.goals.length === 0 ? (
        <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
          <strong>还没有已启用的长期目标</strong>
          <p>点击右上角「新建长期目标」，用自然语言描述你想推进的方向。</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary hover:shadow-sm disabled:opacity-50" onClick={() => session.startNewGoalDraft()}>
              ＋ 澄清第一个长期目标
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {snapshot.goals.map(goal => {
            const avgProgress = goal.attributes.length
              ? goal.attributes.reduce((sum, attr) => sum + attr.progress, 0) / goal.attributes.length
              : 0;
            return (
              <Card key={goal.id} className="overflow-hidden p-0">
              <Button
                type="button"
                variant="ghost" className="block h-auto w-full space-y-4 whitespace-normal rounded-xl bg-card p-5 text-left"
                onClick={() => void session.navigate({ view: 'goal', goalId: goal.id })}
              >
                <div className="flex justify-between gap-4 [&_strong]:block [&_small]:mt-1 [&_small]:block [&_small]:text-sm [&_small]:text-ctp-subtext1 [&_b]:text-xs">
                  <span>
                    <strong>{goal.title}</strong>
                    <small>{goal.description}</small>
                  </span>
                  <Badge variant="secondary">{goal.attributes.length} 个属性</Badge>
                </div>
                <div className="flex items-center gap-3 [&_[role=progressbar]]:flex-1"><ProgressBar value={avgProgress} /><CircularProgressCombined value={Math.round(avgProgress)} size={40} aria-label="目标平均进度" /></div>
                <div className="flex flex-wrap gap-2 text-xs text-ctp-subtext1 [&_span]:rounded-md [&_span]:bg-muted [&_span]:px-2 [&_span]:py-1">
                  {goal.attributes.map(attr => (
                    <span key={attr.id}>
                      {attr.name} · {Math.round(attr.progress)}
                    </span>
                  ))}
                </div>
                <Status variant="success"><StatusIndicator /><StatusLabel>已启用</StatusLabel></Status>
                <div className="flex justify-between gap-3 text-xs text-ctp-subtext1">
                  <span>
                    约束：{goal.constraints.items.length ? goal.constraints.items.join('；') : '已确认无额外限制'}
                  </span>
                  <em>查看详情 →</em>
                </div>
              </Button>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
