'use client';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CircularProgressCombined } from '@/components/ui/circular-progress';

import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function GoalDetailView({
  goalId,
  session,
  snapshot,
}: {
  goalId: string;
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const goal = snapshot.goalDetails[goalId] ?? snapshot.goals.find(item => item.id === goalId) ?? null;

  if (!goal) {
    return (
      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <strong>正在加载或找不到该长期目标</strong>
        <Button variant="outline" type="button" className="inline-flex items-center justify-center rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50" onClick={() => void session.navigate({ view: 'goals' })}>
          返回目标总览
        </Button>
      </Card>
    );
  }

  return (
    <>
      <h1>{goal.title}</h1>

      <Card className="rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4 [&_h2]:mt-1">
          <div>
            <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">GOAL ATTRIBUTES</span>
            <h2>目标属性与进度 <small>{goal.attributes.length}</small></h2>
          </div>
          <span className="text-xs text-ctp-subtext1">点击属性追溯关联行动与每笔贡献记录</span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {goal.attributes.map(attr => (
            <Card key={attr.id} className="overflow-hidden p-0">
            <Button
              type="button"
              variant="ghost" className="block h-auto w-full space-y-3 whitespace-normal rounded-lg p-4 text-left"
              onClick={() => void session.navigate({ view: 'attribute', goalId: goal.id, attributeId: attr.id })}
            >
              <div className="flex items-start justify-between gap-3">
                <span>{attr.name}</span>
                <strong>{Math.round(attr.progress)}</strong>
              </div>
              <div className="flex items-center gap-3"><ProgressBar value={attr.progress} /><CircularProgressCombined value={Math.round(attr.progress)} size={40} /></div>
              <p>{attr.description}</p>
              <span className="text-left font-semibold hover:underline">追溯贡献来源 <span>→</span></span>
            </Button>
            </Card>
          ))}
        </div>
      </Card>
    </>
  );
}
