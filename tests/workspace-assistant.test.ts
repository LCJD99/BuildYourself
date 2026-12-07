import { describe, expect, it } from 'vitest';
import { actionsForAssistantWeek, parseWorkspaceCommand } from '../app/v2/domain/workspace-assistant';

const action = {
  actionId: 'action-1',
  title: '高数：全范围限时模拟',
  description: '完成模拟题',
  scheduledDate: '2026-12-07',
  goals: [],
  goalIds: [],
  attributeIds: [],
};

describe('workspace assistant commands', () => {
  const context = { today: '2026-12-07', currentWeekStart: '2026-12-07', goals: [], actions: [action] };

  it('routes progress, review, feedback and goal requests', () => {
    expect(parseWorkspaceCommand('今天还有什么没做', context)).toEqual({ kind: 'summary' });
    expect(parseWorkspaceCommand('打开每周规划', context)).toEqual({ kind: 'navigate', view: 'weekly-plan', label: '每周规划' });
    expect(parseWorkspaceCommand('生成本周复盘', context)).toEqual({ kind: 'navigate', view: 'review', label: '周复盘' });
    expect(parseWorkspaceCommand('记录计划外事情', context)).toEqual({ kind: 'feedback' });
    expect(parseWorkspaceCommand('新建一个学英语的目标', context)).toEqual({ kind: 'new-goal' });
  });

  it('moves a matching task by weekday or exact date', () => {
    expect(parseWorkspaceCommand('把高数模拟挪到周三', context)).toMatchObject({ kind: 'move-action', actionId: 'action-1', date: '2026-12-09' });
    expect(parseWorkspaceCommand('将高数全范围限时模拟移动到2026-12-10', context)).toMatchObject({ kind: 'move-action', actionId: 'action-1', date: '2026-12-10' });
  });

  it('sends other planning requests to the plan agent', () => {
    expect(parseWorkspaceCommand('周六不要安排高强度训练', context)).toEqual({ kind: 'adjust-plan', message: '周六不要安排高强度训练' });
    expect(parseWorkspaceCommand('你好', context)).toEqual({ kind: 'unknown' });
  });

  it('deduplicates actions across goal entries', () => {
    expect(actionsForAssistantWeek({ '2026-12-07': { draft: { actions: [action, action] }, activePlan: null } }, '2026-12-07')).toEqual([action]);
  });
});
