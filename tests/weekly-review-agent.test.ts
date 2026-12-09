vi.mock('../lib/pi-config', async importOriginal => ({ ...await importOriginal<typeof import('../lib/pi-config')>(), requirePiConfig: () => ({ baseUrl: 'https://model.example/v1', model: 'test-model', apiKey: 'test-key' }) }));
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { execFile } = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile }));

import { proposeNextWeekPlanFromReview } from '../lib/weekly-review-agent';

const currentAction = {
  id: 'existing-action', title: '继续练习', description: '巩固本周内容', date: '2026-12-07',
  goalIds: ['goal-1'], attributeIds: ['attribute-1'],
};

function provide(actions: unknown[]) {
  execFile.mockImplementation((...args: unknown[]) => {
    const callback = args.find(value => typeof value === 'function') as (error: unknown, stdout: string, stderr: string) => void;
    callback(null, JSON.stringify({ reply: '已生成下周安排。', actions }), '');
    return { stdin: { end: vi.fn() } };
  });
}

const input = {
  weekStart: '2026-11-30', nextWeekStart: '2026-12-07', summary: '本周完成一半。',
  weekFeedback: '无', nextWeekFeedback: '无', goals: [], weekActions: [currentAction],
  unplannedItems: [], currentActions: [currentAction], completions: { 'existing-action': 0.5 }, priorFeedback: [],
};

beforeEach(() => { execFile.mockReset(); });

describe('weekly review action contract', () => {
  it('discards temporary IDs on new actions', async () => {
    provide([{ operation: 'add', id: 'provider-temporary-id', title: '模拟练习', description: '限时练习', date: '2026-12-08', goalIds: ['goal-1'], attributeIds: ['attribute-1'] }]);
    const result = await proposeNextWeekPlanFromReview(input);
    expect(result.actions[0]).not.toHaveProperty('id');
    expect(result.actions[0].operation).toBe('add');
    expect(JSON.parse(String(execFile.mock.calls[0][1].at(-1))).nextWeekFeedback).toBe('无');
  });

  it('still rejects new actions that reuse an existing identity', async () => {
    provide([{ operation: 'add', id: currentAction.id, title: currentAction.title, description: currentAction.description, date: currentAction.date, goalIds: currentAction.goalIds, attributeIds: currentAction.attributeIds }]);
    await expect(proposeNextWeekPlanFromReview(input)).rejects.toMatchObject({ status: 502, message: expect.stringContaining('不能复用') });
  });

  it('requires updates to keep the exact existing ID', async () => {
    provide([{ operation: 'update', id: 'wrong-id', title: currentAction.title, description: currentAction.description, date: currentAction.date, goalIds: currentAction.goalIds, attributeIds: currentAction.attributeIds }]);
    await expect(proposeNextWeekPlanFromReview(input)).rejects.toMatchObject({ status: 502, message: expect.stringContaining('沿用已有 ID') });
  });
});
