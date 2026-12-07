import { readFileSync } from 'node:fs';
import type {
  Expect,
  Fixture,
  Input,
  RecordRow,
} from './types';

function isStringArray(value: unknown, requireNonEmptyItems = false): value is string[] {
  if (!Array.isArray(value)) {
    return false;
  }

  return value.every((entry) => {
    if (typeof entry !== 'string') {
      return false;
    }

    return !requireNonEmptyItems || entry.length > 0;
  });
}

function isValidInput(input: unknown): input is Input {
  if (!input || typeof input !== 'object') {
    return false;
  }

  const candidate = input as Record<string, unknown>;

  return (
    typeof candidate.message === 'string'
    && Array.isArray(candidate.transcript)
    && Object.hasOwn(candidate, 'currentDraft')
  );
}

function isOptionalNonEmptyStringArray(value: unknown): boolean {
  return value === undefined || isStringArray(value, true);
}

function isOptionalNonNegativeInt(value: unknown): boolean {
  return value === undefined || (Number.isInteger(value) && Number(value) >= 0);
}

function isValidExpect(expect: unknown): expect is Expect {
  if (!expect || typeof expect !== 'object') {
    return false;
  }

  const candidate = expect as Record<string, unknown>;
  const validStatus =
    candidate.status === 'confirmed' || candidate.status === 'needs_clarification';

  return (
    validStatus
    && isOptionalNonNegativeInt(candidate.maxQuestions)
    && isOptionalNonEmptyStringArray(candidate.requiredText)
    && isOptionalNonEmptyStringArray(candidate.forbiddenText)
  );
}

function isValidFixture(item: unknown, seenIds: Set<string>): item is Fixture {
  if (!item || typeof item !== 'object') {
    return false;
  }

  const candidate = item as Record<string, unknown>;
  const hasUniqueId =
    typeof candidate.id === 'string'
    && candidate.id.length > 0
    && !seenIds.has(candidate.id);
  const hasRubric = isStringArray(candidate.rubric) && candidate.rubric.length > 0;

  return (
    hasUniqueId
    && isStringArray(candidate.tags)
    && isValidInput(candidate.input)
    && isValidExpect(candidate.expect)
    && hasRubric
  );
}

export function loadCases(path: string): Fixture[] {
  const seenIds = new Set<string>();
  const lines = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);

  return lines.map((line, index) => {
    const parsed: unknown = JSON.parse(line);

    if (!isValidFixture(parsed, seenIds)) {
      throw new Error(`Invalid case at line ${index + 1}`);
    }

    seenIds.add(parsed.id);
    return parsed;
  });
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1);

  return sorted[index];
}

export function summary(rows: RecordRow[]) {
  const eligible = rows.filter((row) => row.status !== 'infra_error');
  const passed = eligible.filter((row) => row.hardPassed === true).length;
  const infra = rows.filter((row) => row.status === 'infra_error').length;
  const latencies = rows.map((row) => row.latencyMs);

  return {
    total: rows.length,
    passed,
    eligible: eligible.length,
    infra,
    p50: percentile(latencies, 0.5),
    p95: percentile(latencies, 0.95),
  };
}

type CompareVerdict = 'unmatched' | 'infra' | 'tie' | 'improved' | 'regressed';

function classifyVerdict(
  before: RecordRow | undefined,
  after: RecordRow | undefined,
): CompareVerdict {
  if (!before || !after) {
    return 'unmatched';
  }

  if (before.status === 'infra_error' || after.status === 'infra_error') {
    return 'infra';
  }

  const beforePassed = before.hardPassed === true;
  const afterPassed = after.hardPassed === true;

  if (beforePassed === afterPassed) {
    return 'tie';
  }

  return afterPassed ? 'improved' : 'regressed';
}

export function compare(base: RecordRow[], candidate: RecordRow[]) {
  const toKey = (row: RecordRow) => `${row.caseId}#${row.repeatIndex}`;
  const baseByKey = new Map(base.map((row) => [toKey(row), row]));
  const candidateByKey = new Map(candidate.map((row) => [toKey(row), row]));
  const allKeys = [...new Set([...baseByKey.keys(), ...candidateByKey.keys()])].sort();

  return allKeys.map((id) => {
    const before = baseByKey.get(id);
    const after = candidateByKey.get(id);

    return {
      id,
      verdict: classifyVerdict(before, after),
      before,
      after,
    };
  });
}
