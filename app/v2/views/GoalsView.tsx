'use client';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Status, StatusIndicator, StatusLabel } from '@/components/ui/status';
import { Card } from '@/components/ui/card';
import { GripVertical } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WorkspaceSession, WorkspaceSnapshot } from '../session/workspace-session';
import { ProgressBar } from './shared';

export function GoalsView({
  session,
  snapshot,
}: {
  session: WorkspaceSession;
  snapshot: WorkspaceSnapshot;
}) {
  const [goalOrder, setGoalOrder] = useState<string[]>([]);
  const [draggedGoal, setDraggedGoal] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('buildyourself-goal-order') ?? '[]');
      if (Array.isArray(saved) && saved.every(id => typeof id === 'string')) setGoalOrder(saved);
    } catch { /* use the current goal order */ }
  }, []);

  const orderedGoals = [...snapshot.goals].sort((a, b) => {
    const aIndex = goalOrder.indexOf(a.id);
    const bIndex = goalOrder.indexOf(b.id);
    return (aIndex < 0 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex < 0 ? Number.MAX_SAFE_INTEGER : bIndex);
  });

  function moveGoal(targetId: string) {
    if (!draggedGoal || draggedGoal === targetId) return;
    setGoalOrder(current => {
      const ids = orderedGoals.map(goal => goal.id).filter(id => id !== draggedGoal);
      ids.splice(ids.indexOf(targetId), 0, draggedGoal);
      localStorage.setItem('buildyourself-goal-order', JSON.stringify(ids));
      return ids;
    });
    setDraggedGoal(null);
  }

  return (
    <>
      <div className="space-y-3">
        <span className="block font-mono text-xs uppercase tracking-widest text-ctp-subtext1">ENABLED GOALS</span>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start [&_p]:mt-3 [&_p]:max-w-3xl [&_p]:text-sm [&_p]:leading-6 [&_p]:text-ctp-subtext1">
          <div>
            <h1>长期目标总览</h1>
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
          {orderedGoals.map(goal => {
            const avgProgress = goal.attributes.length
              ? goal.attributes.reduce((sum, attr) => sum + attr.progress, 0) / goal.attributes.length
              : 0;
            return (
              <Card
                key={goal.id}
                draggable
                onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; setDraggedGoal(goal.id); }}
                onDragEnd={() => setDraggedGoal(null)}
                onDragOver={event => event.preventDefault()}
                onDrop={event => { event.preventDefault(); moveGoal(goal.id); }}
                className={`relative overflow-hidden p-0 transition-opacity ${draggedGoal === goal.id ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'}`}
              >
              <Button
                type="button"
                variant="ghost" className="block h-auto w-full space-y-4 whitespace-normal rounded-xl bg-card p-5 text-left"
                onClick={() => void session.navigate({ view: 'goal', goalId: goal.id })}
              >
                <GripVertical aria-label="拖动调整目标顺序" className="absolute right-3 top-3 size-4 text-ctp-subtext1" />
                <div className="flex justify-between gap-4 [&_strong]:block [&_small]:mt-1 [&_small]:block [&_small]:text-sm [&_small]:text-ctp-subtext1 [&_b]:text-xs">
                  <span>
                    <strong>{goal.title}</strong>
                    <small>{goal.description}</small>
                  </span>
                  <Badge variant="secondary">{goal.attributes.length} 个属性</Badge>
                </div>
                <div className="flex items-center gap-3 [&_[data-slot=progress]]:flex-1">
                  <ProgressBar value={avgProgress} />
                  <span className="shrink-0 text-sm font-medium tabular-nums text-ctp-subtext1">
                    {Math.round(avgProgress)}%
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-ctp-subtext1 [&_span]:rounded-md [&_span]:bg-muted [&_span]:px-2 [&_span]:py-1">
                  {goal.attributes.map(attr => (
                    <span key={attr.id}>
                      {attr.name} · {Math.round(attr.progress)}
                    </span>
                  ))}
                </div>
                <Status variant="success"><StatusIndicator /><StatusLabel>已启用</StatusLabel></Status>
                <div className="flex justify-between gap-3 text-xs text-ctp-subtext1">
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
