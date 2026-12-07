import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { proposeGoalDraft } from '../lib/goal-draft-agent';
import { GoalDraftError } from '../lib/goal-drafts-v2';
import { compare, loadCases, summary } from './core';
import { regrade } from './graders/goal-draft';
import type { Fixture, RecordRow, Status } from './types';

const GOAL_DRAFT_DATASET = 'evals/cases/goal-draft.v1.jsonl';
const INFRA_ERROR_PATTERN = /找不到 PI 命令|PI Agent 响应超时|PI Agent 调用失败/;

type RunMetadata = {
  runId: string;
  gitCommit: string;
  gitDirty: boolean;
  promptFileHash: string;
  datasetHash: string;
  agent: string;
  model: string;
};

type EvalJob = {
  fixture: Fixture;
  repeatIndex: number;
};

function parseFlagKey(flag: string | undefined, allowed: string[]): string {
  if (!flag || !flag.startsWith('--')) {
    throw new Error(`无效参数: ${flag ?? ''}`);
  }

  const key = flag.slice(2);

  if (!allowed.includes(key)) {
    throw new Error(`无效参数: ${flag}`);
  }

  return key;
}

function parseOptions(rawArgs: string[], allowed: string[]): Record<string, string> {
  const queue = [...rawArgs];
  const parsed: Record<string, string> = {};

  while (queue.length > 0) {
    const flag = queue.shift();
    const key = parseFlagKey(flag, allowed);
    const value = queue.shift();

    if (parsed[key] !== undefined || value === undefined || value.startsWith('--')) {
      throw new Error(`无效参数: ${flag ?? ''}`);
    }

    parsed[key] = value;
  }

  return parsed;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? fallback : Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error('并发和重复次数须为正整数');
  }

  return parsed;
}

function readRecords(path: string): RecordRow[] {
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as RecordRow);
}

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function runGit(gitArgs: string[]): string {
  return execFileSync('git', gitArgs, { encoding: 'utf8' }).trim();
}

function formatPassRate(passed: number, eligible: number): string {
  if (eligible === 0) {
    return 'N/A';
  }

  return `${((100 * passed) / eligible).toFixed(1)}%`;
}

function printSummary(label: string, records: RecordRow[]): void {
  const stats = summary(records);
  const rate = formatPassRate(stats.passed, stats.eligible);
  const latency = `${stats.p50 ?? 'N/A'}/${stats.p95 ?? 'N/A'} ms`;

  console.log(
    `${label}: hard pass ${stats.passed}/${stats.eligible} (${rate}); `
    + `infra ${stats.infra}/${stats.total}; latency p50/p95 ${latency}`,
  );

  const failures = records.filter(
    (record) => record.status !== 'ok' || record.hardPassed === false,
  );

  for (const record of failures) {
    const failedChecks = record.hardChecks
      .filter((check) => !check.passed)
      .map((check) => check.name)
      .join(', ');
    const reason = record.error ?? failedChecks;

    console.log(`  ${record.caseId}#${record.repeatIndex}: ${record.status} ${reason}`);
  }
}

function classifyAgentError(error: unknown): { status: Status; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  const isParseError = error instanceof GoalDraftError && !INFRA_ERROR_PATTERN.test(message);

  return {
    status: isParseError ? 'parse_error' : 'infra_error',
    message,
  };
}

async function executeJob(job: EvalJob, metadata: RunMetadata): Promise<RecordRow> {
  const startedAt = Date.now();
  let output: RecordRow['output'] = null;
  let status: Status = 'ok';
  let errorMessage: string | null = null;

  try {
    output = await proposeGoalDraft(job.fixture.input);
  } catch (error) {
    const classified = classifyAgentError(error);
    status = classified.status;
    errorMessage = classified.message;
  }

  return regrade({
    ...metadata,
    timestamp: new Date(startedAt).toISOString(),
    caseId: job.fixture.id,
    repeatIndex: job.repeatIndex,
    latencyMs: Date.now() - startedAt,
    status,
    error: errorMessage,
    input: job.fixture.input,
    expect: job.fixture.expect,
    output,
    hardChecks: [],
    hardPassed: null,
  });
}

function buildRunMetadata(model: string): RunMetadata {
  return {
    runId: randomUUID(),
    gitCommit: runGit(['rev-parse', 'HEAD']),
    gitDirty: runGit(['status', '--porcelain']).length > 0,
    promptFileHash: sha256File('lib/goal-draft-agent.ts'),
    datasetHash: sha256File(GOAL_DRAFT_DATASET),
    agent: 'goal-draft',
    model,
  };
}

function selectFixtures(options: Record<string, string>): Fixture[] {
  const allCases = loadCases(GOAL_DRAFT_DATASET);
  const selected = allCases.filter((item) => {
    const matchesCase = !options.case || item.id === options.case;
    const matchesSuite = options.suite !== 'smoke' || item.tags.includes('smoke');
    return matchesCase && matchesSuite;
  });

  if (selected.length === 0) {
    throw new Error('没有匹配用例');
  }

  return selected;
}

function buildJobs(fixtures: Fixture[], repeat: number): EvalJob[] {
  return fixtures.flatMap((fixture) => {
    return Array.from({ length: repeat }, (_, repeatIndex) => ({ fixture, repeatIndex }));
  });
}

function formatRecordVerdict(record: RecordRow): string {
  if (record.hardPassed === null) {
    return '';
  }

  return record.hardPassed ? 'PASS' : 'FAIL';
}

async function runEvalCommand(rawArgs: string[]): Promise<void> {
  const options = parseOptions(rawArgs, [
    'agent',
    'suite',
    'model',
    'concurrency',
    'repeat',
    'case',
    'out',
  ]);
  const validSuite = !options.suite || options.suite === 'smoke' || options.suite === 'all';

  if (options.agent !== 'goal-draft' || !validSuite) {
    throw new Error('指定 --agent goal-draft 和 --suite smoke|all');
  }

  const model = options.model ?? process.env.BUILDYOURSELF_AGENT_MODEL;

  if (!model) {
    throw new Error('请通过 --model 或 BUILDYOURSELF_AGENT_MODEL 指定模型');
  }

  process.env.BUILDYOURSELF_AGENT_MODEL = model;

  const fixtures = selectFixtures(options);
  const concurrency = parsePositiveInt(options.concurrency, 2);
  const repeat = parsePositiveInt(options.repeat, 1);
  const jobs = buildJobs(fixtures, repeat);
  const metadata = buildRunMetadata(model);
  const outPath = options.out ?? `evals/runs/${metadata.runId}.jsonl`;

  mkdirSync(dirname(outPath), { recursive: true });
  // Refuse to overwrite an existing snapshot accidentally.
  writeFileSync(outPath, '', { flag: 'wx' });

  const records: RecordRow[] = [];
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, jobs.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < jobs.length) {
        const job = jobs[nextIndex];
        nextIndex += 1;

        const record = await executeJob(job, metadata);
        records.push(record);
        appendFileSync(outPath, `${JSON.stringify(record)}\n`);

        const verdict = formatRecordVerdict(record);
        const header = `${record.caseId}#${job.repeatIndex}`;
        console.log(`${header}: ${record.status} ${verdict} (${record.latencyMs} ms)`);
      }
    }),
  );

  printSummary('run', records);
  console.log(`快照: ${outPath}`);
}

function gradeCommand(rawArgs: string[]): void {
  const options = parseOptions(rawArgs, ['input', 'out']);

  if (!options.input) {
    throw new Error('需要 --input');
  }

  const graded = readRecords(options.input).map(regrade);

  if (graded.length === 0) {
    throw new Error('快照为空');
  }

  printSummary('grade', graded);

  if (options.out) {
    mkdirSync(dirname(options.out), { recursive: true });
    const content = `${graded.map((row) => JSON.stringify(row)).join('\n')}\n`;
    writeFileSync(options.out, content, { flag: 'wx' });
    console.log(`重评分: ${options.out}`);
  }
}

function formatCompareSide(row: RecordRow | undefined): string {
  return JSON.stringify({
    status: row?.status,
    passed: row?.hardPassed,
    output: row?.output,
  });
}

function compareCommand(rawArgs: string[]): void {
  const options = parseOptions(rawArgs, ['base', 'candidate']);

  if (!options.base || !options.candidate) {
    throw new Error('需要 --base 和 --candidate');
  }

  const baseRows = readRecords(options.base);
  const candidateRows = readRecords(options.candidate);

  if (baseRows.length === 0 || candidateRows.length === 0) {
    throw new Error('快照为空');
  }

  printSummary('base', baseRows);
  printSummary('candidate', candidateRows);

  for (const item of compare(baseRows, candidateRows)) {
    const baseView = formatCompareSide(item.before);
    const candidateView = formatCompareSide(item.after);

    console.log(`${item.id}: ${item.verdict}\n  base: ${baseView}\n  candidate: ${candidateView}`);
  }
}

async function main(): Promise<void> {
  const [command, ...restArgs] = process.argv.slice(2);

  if (command === 'run') {
    await runEvalCommand(restArgs);
    return;
  }

  if (command === 'grade') {
    gradeCommand(restArgs);
    return;
  }

  if (command === 'compare') {
    compareCommand(restArgs);
    return;
  }

  throw new Error('用法: npm run eval -- run|grade|compare ...');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
