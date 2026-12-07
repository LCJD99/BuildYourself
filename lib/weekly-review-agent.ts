import { execFile } from 'node:child_process';
import { GoalDraftError } from './goal-drafts-v2';
import type { GoalV2 } from './goal-drafts-v2';
import type { WeeklyPlanAction, WeeklyPlanAgentResult } from './weekly-plan-agent';

export type WeeklyReviewSummaryAgentResult = {
  summary: string;
};

export type WeeklyReviewNextWeekAgentResult = {
  reply: string;
  actions: WeeklyPlanAgentResult['actions'];
};

export type WeeklyReviewAgentResult = WeeklyReviewSummaryAgentResult & WeeklyReviewNextWeekAgentResult;

const summarySystemPrompt = `你负责总结本周工作。输入字段 weekActions 是本周计划内行动，completions 与 priorFeedback 是这些行动的最新完成度和反馈记录，unplannedItems 是本周计划外行动与杂项及其原始反馈。总结应结合本周实际发生的计划内行动、计划外行动和杂项，明确区分有目标属性收益的计划外行动与无属性收益的杂项，不臆造未发生的结果。只返回一个 JSON 对象：{"summary":"本周工作总结"}。只输出 JSON，不用 Markdown。`;

const nextWeekSystemPrompt = `你负责根据本周复盘总结、用户对本周和下周的意见以及本周未完成行动，提出下周行动规划草稿。输入字段 summary 是本周复盘总结，weekFeedback 与 nextWeekFeedback 是用户分别对本周和下周的意见，值为“无”表示没有额外意见；weekActions 是本周计划内行动，unplannedItems 是本周计划外行动与杂项，currentActions 是已有的下周草稿行动和待延续的未完成行动。只返回一个 JSON 对象：{"reply":"简短中文反馈","actions":[{"operation":"add 或 update","id":"update 时填写已存在行动 ID","title":"行动名称","description":"说明","date":"YYYY-MM-DD","goalIds":["目标 ID"],"attributeIds":["属性 ID"]}]}。必须把所有未完成的行动作为 update 保留原 ID，并安排在下一周；不得把它们改成不同 ID 的新行动。完成度为 null 或小于 1 的行动都视为未完成。保留已有下周行动，除非用户明确要求删除（系统不支持删除，请说明）。每项行动关联有效目标和该目标属性，安排日期限下一周。update 必须使用输入中 currentActions 的准确 id；add 必须完全省略 id 字段，不得填写临时 ID、行动名称或任何字符串。只输出 JSON，不用 Markdown。`;

const combinedSystemPrompt = `你负责总结本周工作，并根据用户分别对本周和下周的意见提出下周行动规划草稿。输入字段 weekFeedback 与 nextWeekFeedback 值为“无”表示没有额外意见；weekActions 是本周计划内行动及评估，unplannedItems 是本周计划外行动与杂项及其原始反馈，currentActions 是已有的下周草稿行动和待延续行动。总结应结合本周实际发生的计划内行动、计划外行动和杂项，区分计划外行动与无属性收益的杂项，不臆造结果。只返回一个 JSON 对象：{"summary":"本周工作总结","reply":"简短中文反馈","actions":[{"operation":"add 或 update","id":"update 时填写已存在行动 ID","title":"行动名称","description":"说明","date":"YYYY-MM-DD","goalIds":["目标 ID"],"attributeIds":["属性 ID"]}]}。必须把所有未完成的行动作为 update 保留原 ID，并安排在下一周；不得把它们改成不同 ID 的新行动。完成度为 null 或小于 1 的行动都视为未完成。保留已有下周行动，除非用户明确要求删除（系统不支持删除，请说明）。每项行动关联有效目标和该目标属性，安排日期限下一周。update 必须使用输入中 currentActions 的准确 id；add 必须完全省略 id 字段，不得填写临时 ID、行动名称或任何字符串。只输出 JSON，不用 Markdown。`;

function invoke(prompt: string, systemPrompt: string): Promise<string> {
  const command = process.env.BUILDYOURSELF_PI_BIN || 'pi';
  const args = ['--print', '--mode', 'text', '--no-session', '--no-tools', '--no-extensions', '--no-mcp', '--no-skills', '--no-context-files', '--no-prompt-templates'];
  if (process.env.BUILDYOURSELF_AGENT_MODEL) args.push('--model', process.env.BUILDYOURSELF_AGENT_MODEL);
  args.push('--thinking', 'minimal', '--system-prompt', systemPrompt, '--', prompt);
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (!error) return resolve(stdout);
      const childError = error as NodeJS.ErrnoException & { killed?: boolean };
      if (childError.code === 'ENOENT') reject(new GoalDraftError(`找不到 PI 命令「${command}」。`, 503));
      else if (childError.killed || childError.code === 'ETIMEDOUT') reject(new GoalDraftError('PI Agent 响应超时。', 504));
      else reject(new GoalDraftError('PI Agent 调用失败。', 502));
    });
    child.stdin?.end();
  });
}

function parseAgentJson(rawText: string): Record<string, unknown> {
  let text = rawText.trim();
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) text = fenced[1];
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new GoalDraftError('PI Agent 必须返回有效 JSON。', 502); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new GoalDraftError('PI Agent 返回格式无效。', 502);
  return raw as Record<string, unknown>;
}

function parseProposedActions(rawActions: unknown[], existingIds: Set<string>): WeeklyPlanAgentResult['actions'] {
  if (rawActions.length > 100) throw new GoalDraftError('PI Agent 返回的行动过多。', 502);
  return rawActions.map((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new GoalDraftError(`第 ${index + 1} 个行动格式无效。`, 502);
    const action = value as Record<string, unknown>;
    if ((action.operation !== 'add' && action.operation !== 'update')
      || typeof action.title !== 'string' || !action.title.trim()
      || typeof action.description !== 'string' || typeof action.date !== 'string'
      || !Array.isArray(action.goalIds) || !action.goalIds.every(id => typeof id === 'string')
      || !Array.isArray(action.attributeIds) || !action.attributeIds.every(id => typeof id === 'string')) {
      throw new GoalDraftError(`第 ${index + 1} 个行动内容无效。`, 502);
    }
    const operation = action.operation as 'add' | 'update';
    if (action.operation === 'update' && (typeof action.id !== 'string' || !existingIds.has(action.id))) {
      throw new GoalDraftError(`第 ${index + 1} 个延续行动必须沿用已有 ID。`, 502);
    }
    if (action.operation === 'add' && action.id !== undefined && action.id !== null && typeof action.id !== 'string') {
      throw new GoalDraftError(`第 ${index + 1} 个新增行动 ID 必须省略或是临时文本 ID。`, 502);
    }
    if (action.operation === 'add' && typeof action.id === 'string' && action.id.trim() && existingIds.has(action.id.trim())) {
      throw new GoalDraftError(`第 ${index + 1} 个新增行动不能复用现有行动 ID。`, 502);
    }
    return {
      operation,
      ...(operation === 'update' ? { id: action.id as string } : {}),
      title: action.title.trim(), description: action.description.trim(), date: action.date,
      goalIds: action.goalIds as string[], attributeIds: action.attributeIds as string[],
    };
  });
}

export async function proposeWeeklyReviewSummary(input: {
  weekStart: string;
  goals: GoalV2[];
  weekActions: WeeklyPlanAction[];
  unplannedItems: unknown[];
  completions: Record<string, number | null>;
  priorFeedback: unknown[];
}): Promise<WeeklyReviewSummaryAgentResult> {
  const result = parseAgentJson(await invoke(JSON.stringify(input), summarySystemPrompt));
  if (typeof result.summary !== 'string' || !result.summary.trim()) {
    throw new GoalDraftError('PI Agent 必须返回本周工作总结。', 502);
  }
  return { summary: result.summary.trim() };
}

export async function proposeNextWeekPlanFromReview(input: {
  weekStart: string;
  nextWeekStart: string;
  summary: string;
  weekFeedback: string;
  nextWeekFeedback: string;
  goals: GoalV2[];
  weekActions: WeeklyPlanAction[];
  unplannedItems: unknown[];
  currentActions: WeeklyPlanAction[];
  completions: Record<string, number | null>;
  priorFeedback: unknown[];
}): Promise<WeeklyReviewNextWeekAgentResult> {
  const result = parseAgentJson(await invoke(JSON.stringify(input), nextWeekSystemPrompt));
  if (typeof result.reply !== 'string' || !result.reply.trim() || !Array.isArray(result.actions)) {
    throw new GoalDraftError('PI Agent 必须返回回复和下周行动列表。', 502);
  }
  const existingIds = new Set(input.currentActions.map(action => action.id));
  return { reply: result.reply.trim(), actions: parseProposedActions(result.actions, existingIds) };
}

export async function proposeWeeklyReview(input: {
  weekStart: string;
  nextWeekStart: string;
  weekFeedback: string;
  nextWeekFeedback: string;
  goals: GoalV2[];
  weekActions: WeeklyPlanAction[];
  unplannedItems: unknown[];
  currentActions: WeeklyPlanAction[];
  completions: Record<string, number | null>;
  priorFeedback: unknown[];
}): Promise<WeeklyReviewAgentResult> {
  const result = parseAgentJson(await invoke(JSON.stringify(input), combinedSystemPrompt));
  if (typeof result.summary !== 'string' || !result.summary.trim() || typeof result.reply !== 'string' || !result.reply.trim() || !Array.isArray(result.actions)) {
    throw new GoalDraftError('PI Agent 必须返回总结、回复和行动列表。', 502);
  }
  const existingIds = new Set(input.currentActions.map(action => action.id));
  return {
    summary: result.summary.trim(),
    reply: result.reply.trim(),
    actions: parseProposedActions(result.actions, existingIds),
  };
}
