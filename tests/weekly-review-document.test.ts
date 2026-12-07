import { describe, expect, it } from 'vitest';
import { buildWeeklyReviewHtml } from '../lib/weekly-review-document';
import type { WeeklyPlanBundle, WeeklyReviewSnapshot } from '../app/v2/gateway/types';

const draft = {
  id: 'plan-1',
  weekStart: '2026-12-14',
  revision: 2,
  activeRevision: null,
  status: 'draft' as const,
  actions: [{
    actionId: 'action-1',
    title: '继续练习',
    description: '完成 <基础> 任务',
    scheduledDate: '2026-12-14',
    goals: [],
    goalIds: [],
    attributeIds: [],
  }],
  reply: '',
  userMessage: null,
  createdAt: '2026-12-13T00:00:00.000Z',
};

const reviewSnapshot: WeeklyReviewSnapshot = {
  review: {
    id: 'review-1',
    weekStart: '2026-12-07',
    status: 'draft_generated',
    summary: '完成 <练习> 并记录 "真实结果"。',
    weekFeedback: '本周节奏 & 反馈',
    nextWeekFeedback: '下周继续\n巩固练习',
    nextWeekStart: '2026-12-14',
    planId: 'plan-1',
    revision: 2,
    canSubmitFeedback: false,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  },
  nextWeekPlan: {
    weekStart: '2026-12-14',
    plan: draft,
    draft,
    activePlan: null,
    activeRevision: null,
    versions: [draft],
    generation: { status: 'ready', weekStart: '2026-12-14', error: null, planId: null, updatedAt: null, goals: [] },
  },
};

describe('weekly review document', () => {
  it('renders a standalone report and escapes saved content', () => {
    const html = buildWeeklyReviewHtml('2026-12-07', reviewSnapshot, {});
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('周复盘报告');
    expect(html).toContain('完成 &lt;练习&gt; 并记录 &quot;真实结果&quot;。');
    expect(html).toContain('完成 &lt;基础&gt; 任务');
    expect(html).toContain('下周继续<br>巩固练习');
    expect(html).toContain('window.print()');
    expect(html).toContain('草稿 v2');
    expect(html).not.toContain('<练习>');
  });

  it('returns no document when the review has not been generated', () => {
    expect(buildWeeklyReviewHtml('2026-12-07', undefined, {})).toBe('');
  });
});
