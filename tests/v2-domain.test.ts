import { describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  shiftMonth,
  shiftWeekStart,
  todayInTimeZone,
  weekStartForDate,
} from '../app/v2/domain/calendar';
import {
  canNavigateBack,
  createInitialNavigation,
  decodeNavigationFromSearch,
  encodeNavigationToSearch,
  reduceNavigation,
} from '../app/v2/domain/navigation';

describe('calendar domain utilities', () => {
  it('computes YYYY-MM-DD in user timeZone and Monday-anchored weekStart', () => {
    // 2026-11-30T16:30:00Z is 2026-12-01 00:30 in Asia/Shanghai.
    const instant = new Date('2026-11-30T16:30:00.000Z');
    expect(todayInTimeZone('UTC', instant)).toBe('2026-11-30');
    expect(todayInTimeZone('Asia/Shanghai', instant)).toBe('2026-12-01');

    expect(weekStartForDate('2026-12-01')).toBe('2026-11-30');
    expect(weekStartForDate('2026-12-06')).toBe('2026-11-30');
    expect(shiftWeekStart('2026-11-30', 1)).toBe('2026-12-07');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('builds a Monday-first 6x7 month grid', () => {
    const grid = buildMonthGrid('2026-12');
    expect(grid).toHaveLength(6);
    expect(grid[0]).toHaveLength(7);
    // 2026-12-01 is Tuesday, so Monday cell is 2026-11-30.
    expect(grid[0][0]).toEqual({ date: '2026-11-30', day: 30, inMonth: false });
    expect(grid[0][1]).toEqual({ date: '2026-12-01', day: 1, inMonth: true });
  });
});

describe('navigation state machine', () => {
  const defaults = { today: '2026-12-01', currentWeekStart: '2026-11-30' };

  it('keeps overlays mutually exclusive and supports back history', () => {
    let state = createInitialNavigation();
    expect(canNavigateBack(state)).toBe(false);

    state = reduceNavigation(state, { type: 'open-goal-draft', draftId: 'draft-1' }, defaults);
    expect(state.overlay).toEqual({ kind: 'goal-draft', draftId: 'draft-1' });

    state = reduceNavigation(
      state,
      { type: 'open-feedback', actionId: 'act-1', actionTitle: '练习口语', defaultDate: '2026-12-01' },
      defaults,
    );
    expect(state.overlay.kind).toBe('feedback');

    state = reduceNavigation(state, { type: 'navigate', route: { view: 'goal', goalId: 'goal-1' } }, defaults);
    expect(state.overlay).toEqual({ kind: 'none' });
    expect(canNavigateBack(state)).toBe(true);

    state = reduceNavigation(
      state,
      { type: 'navigate', route: { view: 'attribute', goalId: 'goal-1', attributeId: 'attr-1' } },
      defaults,
    );
    state = reduceNavigation(state, { type: 'back' }, defaults);
    expect(state.route).toEqual({ view: 'goal', goalId: 'goal-1' });
  });

  it('round-trips route and overlay context through URL search params', () => {
    const original = {
      route: { view: 'attribute' as const, goalId: 'goal-1', attributeId: 'attr-2' },
      overlay: { kind: 'goal-draft' as const, draftId: 'draft-9' },
      history: [],
    };
    const search = encodeNavigationToSearch(original);
    const decoded = decodeNavigationFromSearch(search, defaults);
    expect(decoded.route).toEqual(original.route);
    expect(decoded.overlay).toEqual(original.overlay);

    // Invalid weekStart falls back to currentWeekStart.
    const invalidWeek = decodeNavigationFromSearch('?view=weekly-plan&weekStart=2026-12-01', defaults);
    expect(invalidWeek.route).toEqual({ view: 'weekly-plan', weekStart: '2026-11-30' });
  });
});
