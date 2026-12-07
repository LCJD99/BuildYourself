import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compare, loadCases, summary } from '../evals/core';
import { grade, regrade } from '../evals/graders/goal-draft';
import type { Expect, RecordRow } from '../evals/types';

const sampleOutput = {
  reply: '我们继续明确目标。',
  draft: {
    title: '学英语',
    description: '练习英语表达',
    constraints: {
      status: 'needs_clarification' as const,
      items: [],
    },
    attributes: [
      {
        name: '表达',
        description: '能否介绍项目',
      },
    ],
    clarifyingQuestions: ['何时完成？'],
  },
};

const sampleExpect: Expect = {
  status: 'needs_clarification',
};

const sampleRow: RecordRow = {
  runId: 'test-run',
  timestamp: '2026-12-07T00:00:00.000Z',
  gitCommit: '0000000',
  gitDirty: false,
  promptFileHash: 'prompt-hash',
  datasetHash: 'dataset-hash',
  agent: 'goal-draft',
  model: 'test-model',
  caseId: 'case-a',
  repeatIndex: 0,
  latencyMs: 100,
  status: 'ok',
  error: null,
  input: {
    message: '我想学英语',
    transcript: [],
    currentDraft: null,
  },
  expect: sampleExpect,
  output: sampleOutput,
  hardChecks: [],
  hardPassed: null,
};

describe('goal draft eval', () => {
  it('loads the versioned cases and rejects duplicate IDs', () => {
    const cases = loadCases('evals/cases/goal-draft.v1.jsonl');

    expect(cases.length).toBeGreaterThanOrEqual(12);
    expect(cases.filter((item) => item.tags.includes('smoke'))).toHaveLength(6);

    const tempDir = mkdtempSync(join(tmpdir(), 'eval-'));
    const duplicatePath = join(tempDir, 'cases.jsonl');
    const duplicated = `${JSON.stringify(cases[0])}\n${JSON.stringify(cases[0])}\n`;
    writeFileSync(duplicatePath, duplicated);

    expect(() => loadCases(duplicatePath)).toThrow('Invalid case');
  });

  it('checks valid and invalid drafts, including state and false operation claims', () => {
    expect(grade(sampleOutput, sampleExpect).every((check) => check.passed)).toBe(true);

    const invalidOutput = {
      reply: '已经为你启用目标',
      draft: {
        ...sampleOutput.draft,
        title: '',
        constraints: { status: 'confirmed', items: [] },
        clarifyingQuestions: ['1', '2', '3', '4'],
      },
    };
    const failedNames = grade(invalidOutput, sampleExpect)
      .filter((check) => !check.passed)
      .map((check) => check.name);

    expect(failedNames).toEqual(
      expect.arrayContaining([
        'title',
        'constraints_status',
        'questions_limit',
        'no_completed_action_claim',
      ]),
    );

    const negatedClaimChecks = grade(
      { ...sampleOutput, reply: '草稿已更新，但不代表已经生成每周行动，也不会自动启用目标。' },
      sampleExpect,
    );
    const negatedClaim = negatedClaimChecks.find(
      (check) => check.name === 'no_completed_action_claim',
    );

    expect(negatedClaim?.passed).toBe(true);

    const confirmedChecks = grade(sampleOutput, { status: 'confirmed' });
    const confirmedNoQuestions = confirmedChecks.find(
      (check) => check.name === 'confirmed_no_questions',
    );

    expect(confirmedNoQuestions?.passed).toBe(false);
  });

  it('regrades snapshots without a model and separates infrastructure failures', () => {
    expect(regrade(sampleRow).hardPassed).toBe(true);

    const infraRow = regrade({
      ...sampleRow,
      status: 'infra_error',
      output: null,
    });

    expect(infraRow.hardPassed).toBeNull();
    expect(summary([regrade(sampleRow), infraRow])).toMatchObject({
      passed: 1,
      eligible: 1,
      infra: 1,
    });
  });

  it('compares matching repetitions and detects missing and regressed cases', () => {
    const goodRow = regrade(sampleRow);
    const badRow = regrade({
      ...sampleRow,
      output: { ...sampleOutput, reply: '' },
    });
    const parseErrorRow: RecordRow = {
      ...badRow,
      status: 'parse_error',
      hardPassed: null,
    };
    const otherCaseRow: RecordRow = {
      ...goodRow,
      caseId: 'case-b',
    };

    expect(compare([goodRow], [badRow])[0].verdict).toBe('regressed');
    expect(compare([badRow], [parseErrorRow])[0].verdict).toBe('tie');
    expect(compare([goodRow], [otherCaseRow]).map((item) => item.verdict)).toEqual([
      'unmatched',
      'unmatched',
    ]);
  });
});
