import type { GoalDraftAgentResult, proposeGoalDraft } from '../lib/goal-draft-agent';

export type Input = Parameters<typeof proposeGoalDraft>[0];

export type Expect = {
  status: 'confirmed' | 'needs_clarification';
  maxQuestions?: number;
  requiredText?: string[];
  forbiddenText?: string[];
};

export type Fixture = {
  id: string;
  tags: string[];
  input: Input;
  expect: Expect;
  rubric: string[];
};

export type Check = {
  name: string;
  passed: boolean;
  detail: string;
};

export type Status = 'ok' | 'parse_error' | 'infra_error';

export type RecordRow = {
  runId: string;
  timestamp: string;
  gitCommit: string;
  gitDirty: boolean;
  promptFileHash: string;
  datasetHash: string;
  agent: string;
  model: string;
  caseId: string;
  repeatIndex: number;
  latencyMs: number;
  status: Status;
  error: string | null;
  input: Input;
  expect: Expect;
  output: GoalDraftAgentResult | null;
  hardChecks: Check[];
  hardPassed: boolean | null;
};
