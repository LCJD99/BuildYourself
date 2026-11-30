import { GoalDraftError, listEnabledGoals } from './goal-drafts-v2';
import { listConfirmedWeeklyPlanActions } from './weekly-plans-v2';
import { getLatestActionFeedbackMetaByIds, listUnplannedActionsForCalendar, type UnplannedCalendarAction } from './action-feedback-v2';
import type { WeeklyPlanAction } from './weekly-plan-agent';

const defaultTimeZone = 'Asia/Shanghai';

type CalendarGoal = {
  id: string;
  title: string;
  attributes: Array<{ id: string; name: string }>;
};

export type V2CalendarAction = {
  actionId: string;
  title: string;
  description: string;
  scheduledDate: string | null;
  performedOn: string | null;
  submittedAt: string | null;
  source: 'planned' | 'unplanned';
  goals: CalendarGoal[];
  completionFraction: number | null;
};

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateForMonth(month: string): { start: string; end: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new GoalDraftError('月份格式必须是 YYYY-MM。', 400);
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` };
}

function calendarDate(date: string): string {
  if (!validDate(date)) throw new GoalDraftError('日期格式必须是有效的 YYYY-MM-DD。', 400);
  return date;
}

function calendarTimeZone(value: string | undefined): string {
  const timeZone = value?.trim() || defaultTimeZone;
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format(new Date(0));
  } catch {
    throw new GoalDraftError('时区无效。', 400);
  }
  return timeZone;
}

function readConfirmedActions(startDate: string, endDate: string): WeeklyPlanAction[] {
  return listConfirmedWeeklyPlanActions(startDate, endDate);
}

function mergeGoalLists(existing: CalendarGoal[], incoming: CalendarGoal[]): CalendarGoal[] {
  const goals = new Map<string, CalendarGoal>(existing.map(goal => [goal.id, { ...goal, attributes: [...goal.attributes] }]));
  for (const goal of incoming) {
    const prev = goals.get(goal.id);
    if (!prev) {
      goals.set(goal.id, { ...goal, attributes: [...goal.attributes] });
      continue;
    }
    const attributes = new Map(prev.attributes.map(attr => [attr.id, attr]));
    for (const attr of goal.attributes) attributes.set(attr.id, attr);
    prev.attributes = [...attributes.values()];
  }
  return [...goals.values()];
}

function dailyActionDetails(planned: WeeklyPlanAction[], unplanned: UnplannedCalendarAction[]): V2CalendarAction[] {
  const goalsById = new Map(listEnabledGoals().map(goal => [goal.id, goal]));
  const visibleGoalsForAction = (action: WeeklyPlanAction): CalendarGoal[] => action.goalIds
    .filter(goalId => goalsById.has(goalId))
    .map(goalId => {
      const goal = goalsById.get(goalId)!;
      return {
        id: goal.id,
        title: goal.title,
        attributes: goal.attributes
          .filter(attribute => action.attributeIds.includes(attribute.id))
          .map(attribute => ({ id: attribute.id, name: attribute.name })),
      };
    });

  const actionsById = new Map<string, V2CalendarAction>();

  for (const action of planned) {
    const visibleGoals = visibleGoalsForAction(action);
    const current = actionsById.get(action.id);
    if (current) {
      current.goals = mergeGoalLists(current.goals, visibleGoals);
      continue;
    }
    actionsById.set(action.id, {
      actionId: action.id,
      title: action.title,
      description: action.description,
      scheduledDate: action.date,
      performedOn: null,
      submittedAt: null,
      source: 'planned',
      goals: visibleGoals,
      // Date-only plans have no assessment until the feedback API records one.
      completionFraction: null,
    });
  }

  for (const item of unplanned) {
    const visibleGoals = visibleGoalsForAction(item.action);
    const current = actionsById.get(item.action.id);
    if (current) {
      current.goals = mergeGoalLists(current.goals, visibleGoals);
      continue;
    }
    actionsById.set(item.action.id, {
      actionId: item.action.id,
      title: item.action.title,
      description: item.action.description,
      scheduledDate: null,
      performedOn: item.performedOn,
      submittedAt: item.submittedAt,
      source: 'unplanned',
      goals: visibleGoals,
      completionFraction: item.completionFraction,
    });
  }

  const metaByActionId = getLatestActionFeedbackMetaByIds([...actionsById.keys()]);
  for (const [actionId, action] of actionsById) {
    const meta = metaByActionId[actionId];
    if (!meta) continue;
    action.completionFraction = meta.completionFraction;
    if (action.source === 'planned') {
      action.performedOn = meta.performedOn;
      action.submittedAt = meta.submittedAt;
    } else {
      action.performedOn = meta.performedOn ?? action.performedOn;
      action.submittedAt = meta.submittedAt ?? action.submittedAt;
    }
  }

  return [...actionsById.values()].sort((left, right) =>
    (left.scheduledDate ?? left.performedOn ?? '').localeCompare(right.scheduledDate ?? right.performedOn ?? '')
    || left.actionId.localeCompare(right.actionId));
}

export function getCalendarMonth(month: string, timeZoneValue?: string) {
  const { start, end } = dateForMonth(month);
  const timeZone = calendarTimeZone(timeZoneValue);
  const planned = readConfirmedActions(start, end);
  const unplanned = listUnplannedActionsForCalendar(start, end);
  return {
    month,
    timeZone,
    dates: [...new Set([
      ...planned.map(action => action.date),
      ...unplanned.map(item => item.performedOn),
    ])].sort(),
  };
}

export function getCalendarDay(dateValue: string, timeZoneValue?: string) {
  const date = calendarDate(dateValue);
  const timeZone = calendarTimeZone(timeZoneValue);
  return {
    date,
    timeZone,
    actions: dailyActionDetails(readConfirmedActions(date, date), listUnplannedActionsForCalendar(date, date)),
  };
}
