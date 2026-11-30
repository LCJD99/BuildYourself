import {
  isMondayDateString,
  isValidDateString,
  isValidMonthString,
  monthOfDate,
} from './calendar';

/** Pure discriminated route & exclusive overlay state machine with URL round-trip support. */

export type Route =
  | { view: 'today' }
  | { view: 'goals' }
  | { view: 'goal'; goalId: string }
  | { view: 'attribute'; goalId: string; attributeId: string }
  | { view: 'action'; actionId: string }
  | { view: 'weekly-plan'; weekStart: string }
  | { view: 'calendar'; month: string; date: string }
  | { view: 'review'; weekStart: string };

export type Overlay =
  | { kind: 'none' }
  | { kind: 'goal-draft'; draftId: string | null }
  | { kind: 'feedback'; actionId: string | null; actionTitle: string | null; defaultDate: string }
  | { kind: 'misc-detail'; feedbackId: string };

export type NavigationDefaults = {
  today: string;
  currentWeekStart: string;
};

export type NavigationState = {
  route: Route;
  overlay: Overlay;
  history: Route[];
};

export type NavigationAction =
  | { type: 'navigate'; route: Route; closeOverlay?: boolean }
  | { type: 'back' }
  | { type: 'open-goal-draft'; draftId: string | null }
  | { type: 'set-goal-draft-id'; draftId: string | null }
  | { type: 'open-feedback'; actionId: string | null; actionTitle: string | null; defaultDate: string }
  | { type: 'open-misc-detail'; feedbackId: string }
  | { type: 'close-overlay' };

function routesEqual(a: Route, b: Route): boolean {
  if (a.view !== b.view) return false;
  switch (a.view) {
    case 'today':
    case 'goals':
      return true;
    case 'goal':
      return b.view === 'goal' && a.goalId === b.goalId;
    case 'attribute':
      return b.view === 'attribute' && a.goalId === b.goalId && a.attributeId === b.attributeId;
    case 'action':
      return b.view === 'action' && a.actionId === b.actionId;
    case 'weekly-plan':
      return b.view === 'weekly-plan' && a.weekStart === b.weekStart;
    case 'calendar':
      return b.view === 'calendar' && a.month === b.month && a.date === b.date;
    case 'review':
      return b.view === 'review' && a.weekStart === b.weekStart;
  }
}

export function createInitialNavigation(): NavigationState {
  return {
    route: { view: 'today' },
    overlay: { kind: 'none' },
    history: [],
  };
}

function fallbackParentRoute(route: Route, defaults: NavigationDefaults): Route {
  switch (route.view) {
    case 'attribute':
      return { view: 'goal', goalId: route.goalId };
    case 'goal':
      return { view: 'goals' };
    case 'action':
      return { view: 'today' };
    case 'goals':
    case 'weekly-plan':
    case 'calendar':
    case 'review':
    case 'today':
      void defaults;
      return { view: 'today' };
  }
}

/** Pure reducer transitioning routes, back stack, and mutually exclusive overlays. */
export function reduceNavigation(
  state: NavigationState,
  action: NavigationAction,
  defaults: NavigationDefaults,
): NavigationState {
  switch (action.type) {
    case 'navigate': {
      const nextOverlay = action.closeOverlay === false ? state.overlay : { kind: 'none' as const };
      if (routesEqual(state.route, action.route)) {
        return { ...state, overlay: nextOverlay };
      }
      const nextHistory = action.route.view === 'today'
        ? []
        : [...state.history.slice(-15), state.route];
      return {
        route: action.route,
        overlay: nextOverlay,
        history: nextHistory,
      };
    }
    case 'back': {
      const previous = state.history.at(-1);
      if (previous) {
        return {
          route: previous,
          overlay: { kind: 'none' },
          history: state.history.slice(0, -1),
        };
      }
      return {
        route: fallbackParentRoute(state.route, defaults),
        overlay: { kind: 'none' },
        history: [],
      };
    }
    case 'open-goal-draft':
      return {
        ...state,
        overlay: { kind: 'goal-draft', draftId: action.draftId },
      };
    case 'set-goal-draft-id':
      if (state.overlay.kind !== 'goal-draft') return state;
      return {
        ...state,
        overlay: { kind: 'goal-draft', draftId: action.draftId },
      };
    case 'open-feedback':
      return {
        ...state,
        overlay: {
          kind: 'feedback',
          actionId: action.actionId,
          actionTitle: action.actionTitle,
          defaultDate: action.defaultDate,
        },
      };
    case 'open-misc-detail':
      return {
        ...state,
        overlay: { kind: 'misc-detail', feedbackId: action.feedbackId },
      };
    case 'close-overlay':
      return {
        ...state,
        overlay: { kind: 'none' },
      };
  }
}

/** Whether the top bar should show a back button for the current route. */
export function canNavigateBack(state: NavigationState): boolean {
  return state.route.view !== 'today';
}

/** Encode route and overlay context to URL query parameters for refresh recovery. */
export function encodeNavigationToSearch(state: NavigationState): string {
  const params = new URLSearchParams();
  const { route, overlay } = state;

  if (route.view !== 'today') {
    params.set('view', route.view);
  }
  switch (route.view) {
    case 'goal':
      params.set('goalId', route.goalId);
      break;
    case 'attribute':
      params.set('goalId', route.goalId);
      params.set('attributeId', route.attributeId);
      break;
    case 'action':
      params.set('actionId', route.actionId);
      break;
    case 'weekly-plan':
    case 'review':
      params.set('weekStart', route.weekStart);
      break;
    case 'calendar':
      params.set('month', route.month);
      params.set('date', route.date);
      break;
    case 'today':
    case 'goals':
      break;
  }

  if (overlay.kind === 'goal-draft' && overlay.draftId) {
    params.set('draftId', overlay.draftId);
  } else if (overlay.kind === 'misc-detail') {
    params.set('feedbackId', overlay.feedbackId);
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

/** Restore validated Route and Overlay state from URL search parameters. */
export function decodeNavigationFromSearch(
  search: string,
  defaults: NavigationDefaults,
): NavigationState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const view = params.get('view');
  const goalId = params.get('goalId');
  const attributeId = params.get('attributeId');
  const actionId = params.get('actionId');
  const weekStartParam = params.get('weekStart');
  const monthParam = params.get('month');
  const dateParam = params.get('date');
  const draftId = params.get('draftId');
  const feedbackId = params.get('feedbackId');

  let route: Route = { view: 'today' };
  if (view === 'goals') {
    route = { view: 'goals' };
  } else if (view === 'goal' && goalId) {
    route = { view: 'goal', goalId };
  } else if (view === 'attribute' && goalId && attributeId) {
    route = { view: 'attribute', goalId, attributeId };
  } else if (view === 'action' && actionId) {
    route = { view: 'action', actionId };
  } else if (view === 'weekly-plan') {
    route = {
      view: 'weekly-plan',
      weekStart: isMondayDateString(weekStartParam) ? weekStartParam : defaults.currentWeekStart,
    };
  } else if (view === 'review') {
    route = {
      view: 'review',
      weekStart: isMondayDateString(weekStartParam) ? weekStartParam : defaults.currentWeekStart,
    };
  } else if (view === 'calendar') {
    const date = isValidDateString(dateParam) ? dateParam : defaults.today;
    const month = isValidMonthString(monthParam) ? monthParam : monthOfDate(date);
    route = { view: 'calendar', month, date };
  }

  let overlay: Overlay = { kind: 'none' };
  if (draftId) {
    overlay = { kind: 'goal-draft', draftId };
  } else if (feedbackId) {
    overlay = { kind: 'misc-detail', feedbackId };
  }

  return {
    route,
    overlay,
    history: [],
  };
}
