'use client';

import { BadgeOverflow } from '@/components/ui/badge-overflow';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import type { Route } from '../domain/navigation';
import type { GatewayError } from '../gateway/errors';
import type { ActionGoalSummary, WeeklyPlanGenerationStatus } from '../gateway/types';

export function ProgressBar({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <Progress value={clamped} aria-label="进度" />
  );
}

export function ErrorBanner({ error }: { error: GatewayError | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>{error.message}</AlertTitle>
      {error.issues.length > 0 && (
        <AlertDescription><ul>
          {error.issues.map(issue => (
            <li key={issue}>{issue}</li>
          ))}
        </ul></AlertDescription>
      )}
    </Alert>
  );
}

export function GoalBadgeList({
  goals,
  onSelectGoal,
}: {
  goals: ActionGoalSummary[];
  onSelectGoal?: (goalId: string) => void;
}) {
  if (!goals.length) return null;
  return (
    <BadgeOverflow
      className="flex min-w-0 flex-1 flex-wrap gap-1.5"
      items={goals}
      getBadgeLabel={goal => goal.title}
      renderBadge={goal => (
        <Badge variant="secondary" key={goal.id} title={goal.attributes.map(attr => attr.name).join(' · ')}>
          {onSelectGoal ? <button type="button" aria-label={`${goal.title} ${goal.attributes.map(attr => attr.name).join('、')}`} onClick={() => onSelectGoal(goal.id)}>{goal.title}</button> : <b>{goal.title}</b>}
        </Badge>
      )}
      renderOverflow={count => <Badge variant="secondary" title={goals.map(goal => `${goal.title}：${goal.attributes.map(attr => attr.name).join('、')}`).join('；')}>+{count}</Badge>}
    />
  );
}

export function formatCompletionPercent(value: number | null): string {
  if (value === null) return '待反馈';
  return `${Math.round(value * 100)}%`;
}

export function formatContribution(value: number): string {
  return value.toFixed(2);
}

export function sourceLabel(source: 'planned' | 'unplanned' | 'misc'): string {
  if (source === 'planned') return '计划内';
  if (source === 'unplanned') return '计划外';
  return '杂项';
}

export function sourceStatusVariant(source: 'planned' | 'unplanned' | 'misc') {
  return ({ planned: 'info', unplanned: 'warning', misc: 'default' } as const)[source];
}

export function generationStatusVariant(status: WeeklyPlanGenerationStatus) {
  return ({ not_started: 'default', generating: 'info', ready: 'success', failed: 'error' } as const)[status];
}

export function generationStatusLabel(status: WeeklyPlanGenerationStatus): string {
  switch (status) {
    case 'ready':
      return '规划已生成';
    case 'generating':
      return '正在生成规划…';
    case 'failed':
      return '规划生成失败';
    case 'not_started':
      return '尚未生成规划';
  }
}

export function routeTitle(route: Route): string {
  switch (route.view) {
    case 'today':
      return '今日待办';
    case 'weekly-plan':
      return '每周规划';
    case 'goals':
      return '长期目标';
    case 'goal':
      return '目标详情';
    case 'attribute':
      return '属性贡献追溯';
    case 'action':
      return '行动详情';
    case 'calendar':
      return '进度日历';
    case 'review':
      return '周复盘';
  }
}
