'use client';

import type { Route } from '../domain/navigation';
import type { GatewayError } from '../gateway/errors';
import type { ActionGoalSummary, WeeklyPlanGenerationStatus } from '../gateway/types';

export function ProgressBar({ value, color = '#3d7569' }: { value: number; color?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="progress-track" role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${clamped}%`, background: color }} />
    </div>
  );
}

export function ErrorBanner({ error }: { error: GatewayError | null }) {
  if (!error) return null;
  return (
    <div className={`v2-alert v2-alert-${error.kind}`} role="alert">
      <strong>{error.message}</strong>
      {error.issues.length > 0 && (
        <ul>
          {error.issues.map(issue => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
    </div>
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
    <div className="v2-goal-badges">
      {goals.map(goal => (
        <span className="v2-goal-badge" key={goal.id}>
          {onSelectGoal ? (
            <button type="button" onClick={() => onSelectGoal(goal.id)}>
              {goal.title}
            </button>
          ) : (
            <b>{goal.title}</b>
          )}
          {goal.attributes.length > 0 && (
            <small>{goal.attributes.map(attr => attr.name).join(' · ')}</small>
          )}
        </span>
      ))}
    </div>
  );
}

export function formatCompletionPercent(value: number | null): string {
  if (value === null) return '待反馈';
  return `${Math.round(value * 100)}%`;
}

export function sourceLabel(source: 'planned' | 'unplanned' | 'misc'): string {
  if (source === 'planned') return '计划内';
  if (source === 'unplanned') return '计划外';
  return '杂项';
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
      return '今日行动';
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
