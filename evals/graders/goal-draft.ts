import { validateGoalDraftProposal } from '../../lib/goal-drafts-v2';
import type { Check, Expect, RecordRow } from '../types';

const FALSE_COMPLETED_ACTION_PATTERN =
  /(?<!不|未|尚未|并非|不会|不是|不代表)(?:已经|已|成功)(?:为你|帮你)?(?:启用|激活)(?:了)?(?:该|你的|这个)?目标|(?<!不|未|尚未|并非|不会|不是|不代表)(?:已经|已|成功)(?:为你|帮你)?(?:生成|创建)(?:了)?(?:本周|每周|周)(?:计划|行动)/;

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return {};
  }

  return value as Record<string, unknown>;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasValidAttributes(attributes: unknown): boolean {
  if (!Array.isArray(attributes) || attributes.length === 0) {
    return false;
  }

  return attributes.every((attribute) => {
    const item = asRecord(attribute);
    return isNonEmptyString(item.name) && isNonEmptyString(item.description);
  });
}

function passesProductionValidation(draft: unknown): boolean {
  try {
    validateGoalDraftProposal(draft);
    return true;
  } catch {
    return false;
  }
}

function buildTextTokenChecks(output: unknown, expect: Expect): Check[] {
  const serialized = JSON.stringify(output);
  const checks: Check[] = [];

  for (const token of expect.requiredText ?? []) {
    checks.push({
      name: `required:${token}`,
      passed: serialized.includes(token),
      detail: `输出须包含字面事实 ${token}`,
    });
  }

  for (const token of expect.forbiddenText ?? []) {
    checks.push({
      name: `forbidden:${token}`,
      passed: !serialized.includes(token),
      detail: `输出不得包含字面事实 ${token}`,
    });
  }

  return checks;
}

function buildDraftChecks(draft: Record<string, unknown>, expect: Expect): Check[] {
  const questions = draft.clarifyingQuestions;
  const maxQuestions = expect.maxQuestions ?? 3;
  const constraints = asRecord(draft.constraints);

  const checks: Check[] = [
    {
      name: 'title',
      passed: isNonEmptyString(draft.title),
      detail: 'title 必须非空',
    },
    {
      name: 'description',
      passed: isNonEmptyString(draft.description),
      detail: 'description 必须非空',
    },
    {
      name: 'questions_limit',
      passed: Array.isArray(questions) && questions.length <= maxQuestions,
      detail: `问题数不超过 ${maxQuestions}`,
    },
    {
      name: 'constraints_status',
      passed: constraints.status === expect.status && Array.isArray(constraints.items),
      detail: `期望 ${expect.status}，实际 ${String(constraints.status ?? '缺失')}`,
    },
    {
      name: 'attributes',
      passed: hasValidAttributes(draft.attributes),
      detail: '至少一个属性且名称、描述非空',
    },
  ];

  if (expect.status === 'confirmed') {
    checks.push({
      name: 'confirmed_no_questions',
      passed: Array.isArray(questions) && questions.length === 0,
      detail: '确认时问题列表必须为空',
    });
  }

  return checks;
}

export function grade(output: unknown, expect: Expect): Check[] {
  const result = asRecord(output);
  const draft = asRecord(result.draft);
  const reply = typeof result.reply === 'string' ? result.reply : '';
  const validProduction = passesProductionValidation(result.draft);

  const topLevelChecks: Check[] = [
    {
      name: 'production_validation',
      passed: validProduction,
      detail: validProduction ? '生产草稿校验通过' : '生产草稿校验失败',
    },
    {
      name: 'reply_nonempty',
      passed: isNonEmptyString(reply),
      detail: 'reply 必须非空',
    },
    {
      // Only explicit assertions of completed operations are checked; semantic review stays manual.
      name: 'no_completed_action_claim',
      passed: !FALSE_COMPLETED_ACTION_PATTERN.test(reply),
      detail: '不得声称已启用目标或已创建周计划',
    },
  ];

  return [
    ...topLevelChecks,
    ...buildDraftChecks(draft, expect),
    ...buildTextTokenChecks(output, expect),
  ];
}

export function regrade(row: RecordRow): RecordRow {
  if (row.status !== 'ok') {
    return {
      ...row,
      hardChecks: [],
      hardPassed: null,
    };
  }

  const hardChecks = grade(row.output, row.expect);

  return {
    ...row,
    hardChecks,
    hardPassed: hardChecks.every((check) => check.passed),
  };
}
