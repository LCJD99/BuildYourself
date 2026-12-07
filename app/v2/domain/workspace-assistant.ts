import { addCalendarDays, weekStartForDate } from './calendar';
import type { WeeklyPlanAction } from '../gateway/types';

export type AssistantAction =
  | { kind: 'navigate'; view: 'today' | 'goals' | 'calendar' | 'weekly-plan' | 'review'; label: string }
  | { kind: 'feedback'; actionId?: string }
  | { kind: 'new-goal' }
  | { kind: 'move-action'; actionId: string; title: string; date: string }
  | { kind: 'adjust-plan'; message: string }
  | { kind: 'summary' }
  | { kind: 'unknown' };

const WEEKDAY = /(星期|周)([一二三四五六日天])/;

export function parseWorkspaceCommand(input: string, context: {
  today: string;
  currentWeekStart: string;
  goals: Array<{ id: string; title: string }>;
  actions: WeeklyPlanAction[];
}): AssistantAction {
  const text = input.trim();
  if (/反馈|记录.*(事情|行动)|补报/.test(text) && !/挪|移动|调整/.test(text)) return { kind: 'feedback' };
  if (/新建|创建|新增/.test(text) && /目标/.test(text)) return { kind: 'new-goal' };
  if (/复盘/.test(text) && /生成|开始|做|写/.test(text)) return { kind: 'navigate', view: 'review', label: '周复盘' };
  if (/日历/.test(text)) return { kind: 'navigate', view: 'calendar', label: '进度日历' };
  if (/目标/.test(text) && /(查看|打开|看看|哪里|列表)/.test(text)) return { kind: 'navigate', view: 'goals', label: '长期目标' };
  if (/规划/.test(text) && /(查看|打开|看看|调整|修改|安排)/.test(text)) {
    if (/调整|修改|安排/.test(text) && !/查看|打开|看看/.test(text)) return { kind: 'adjust-plan', message: text };
    return { kind: 'navigate', view: 'weekly-plan', label: '每周规划' };
  }
  if (/今天|今日|待办/.test(text) && !/反馈|记录|补报/.test(text)) {
    if (/(还有什么|哪些|什么任务|待办|进度|完成)/.test(text)) return { kind: 'summary' };
    return { kind: 'navigate', view: 'today', label: '今日待办' };
  }
  if (/这周|本周|一周/.test(text) && /(任务|行动|安排|有什么)/.test(text)) return { kind: 'summary' };

  if (/挪|移动|调到|改到|换到|安排到/.test(text)) {
    const targetDate = resolveMentionedDate(text, context.today, context.currentWeekStart);
    const candidates = context.actions
      .map(action => {
        const normalized = action.title.replace(/[：:，,。.\s]/g, '');
        const phrases = action.title.split(/[：:，,。.\s]/).filter(Boolean);
        const direct = text.includes(action.title) || (action.title.length > 4 && text.includes(action.title.slice(4)));
        const partial = phrases.some(phrase => text.includes(phrase)) || [...normalized].filter(char => text.includes(char)).length / Math.max(normalized.length, 1) >= 0.5;
        return { action, matches: direct || partial };
      })
      .filter(candidate => candidate.matches)
      .sort((a, b) => b.action.title.length - a.action.title.length);
    if (targetDate && candidates[0]) return { kind: 'move-action', actionId: candidates[0].action.actionId, title: candidates[0].action.title, date: targetDate };
  }
  if (/调整|修改|安排|计划/.test(text)) return { kind: 'adjust-plan', message: text };
  return { kind: 'unknown' };
}

function resolveMentionedDate(text: string, today: string, currentWeekStart: string): string | null {
  const weekday = WEEKDAY.exec(text);
  if (weekday) {
    const index = '一二三四五六日天'.indexOf(weekday[2]);
    return addCalendarDays(currentWeekStart, index < 0 ? 6 : index);
  }
  const exact = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (exact) return exact[0];
  if (/今天|今日/.test(text)) return today;
  if (/明天/.test(text)) return addCalendarDays(today, 1);
  if (/后天/.test(text)) return addCalendarDays(today, 2);
  return null;
}

export function actionsForAssistantWeek(plans: Record<string, { draft: { actions: WeeklyPlanAction[] } | null; activePlan: { actions: WeeklyPlanAction[] } | null }>, weekStart: string) {
  return [...new Map((plans[weekStart]?.draft?.actions ?? plans[weekStart]?.activePlan?.actions ?? []).map(action => [action.actionId, action])).values()];
}

export function assistantWeekForDate(date: string) { return weekStartForDate(date); }
