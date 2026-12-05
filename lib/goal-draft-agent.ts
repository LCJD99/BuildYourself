import { execFile } from 'node:child_process';
import { GoalDraftError, validateGoalDraftProposal, type GoalDraftProposal, type GoalDraftV2 } from './goal-drafts-v2';

export type GoalDraftAgentResult = { reply: string; draft: GoalDraftProposal };

const systemPrompt = `你是一位务实的目标规划助手。通过对话帮助用户把长期想法梳理成可以用于制定每周行动的目标草稿。

根据 latestMessage、conversation 和 currentDraft 继续对话。先理解用户想达成的具体结果、现有基础、期限、可投入时间和其他重要限制；只追问会明显影响目标或行动安排的缺失信息，每轮最多问三个具体问题，优先问最关键的问题，不要重复问已经回答的问题。如果用户暂时不知道，可以提出合理选项供其选择，但不要把建议或猜测写成用户已经确认的事实。

结合已知信息主动提出有用的目标描述和候选属性，而不是只罗列问题。属性是可用于评价目标进展的维度，不是具体行动或空泛口号；名称简洁，描述说明如何观察进展。目标、约束或属性仍不明确时保留不确定性，clarifyingQuestions 只包含尚需回答的问题。用户提供新信息时更新完整草稿，同时保留仍然有效的既有事实；用户明确修改时按新信息修正。用户已经明确表示没有其他约束时可以记录这一点，不要为了凑信息反复追问。仅在关键约束已明确且用户确认后将 constraints.status 设为 confirmed；需要澄清时设为 needs_clarification。信息足够时清空 clarifyingQuestions，简洁说明草稿供用户核对，不要自行启用目标或声称计划已生成。

reply 用自然、具体的中文回应，先简要回应用户的情况和当前进展，再提出必要问题或说明下一步。系统会在用户确认目标后另行生成每周规划；不要假装已经创建行动。

只返回一个 JSON 对象，不要 Markdown。必须先输出 reply 字段，以便逐步展示回复，然后输出完整 draft：
{"reply":"中文回复","draft":{"title":"目标名称","description":"基于已知信息的目标描述","constraints":{"status":"needs_clarification 或 confirmed","items":["约束"]},"attributes":[{"name":"属性名称","description":"如何观察该维度的进展"}],"clarifyingQuestions":["尚需澄清的问题"]}}。`

function promptFor(input: {
  message: string;
  transcript: Array<{ role: 'user' | 'assistant'; message: string }>;
  currentDraft: Omit<GoalDraftV2, 'transcript' | 'updatedAt' | 'state' | 'confirmedGoalId'> | null;
}) {
  return JSON.stringify({
    task: 'clarify_goal',
    latestMessage: input.message,
    conversation: input.transcript,
    currentDraft: input.currentDraft,
  });
}

function runPi(prompt: string, onReply?: (reply: string) => void): Promise<string> {
  const command = process.env.BUILDYOURSELF_PI_BIN || 'pi';
  const model = process.env.BUILDYOURSELF_AGENT_MODEL;
  const args = [
    '--print', '--mode', 'text', '--no-session', '--no-tools', '--no-extensions', '--no-mcp', '--no-skills',
    '--no-context-files', '--no-prompt-templates',
  ];
  if (model) args.push('--model', model);
  args.push('--thinking', 'minimal', '--system-prompt', systemPrompt, '--', prompt);

  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) {
        const childError = error as NodeJS.ErrnoException & { killed?: boolean };
        if (childError.code === 'ENOENT') {
          reject(new GoalDraftError(`找不到 PI 命令「${command}」，请设置 BUILDYOURSELF_PI_BIN。`, 503));
        } else if (childError.killed || childError.code === 'ETIMEDOUT') {
          reject(new GoalDraftError('PI Agent 响应超时，请检查模型服务后重试。', 504));
        } else {
          reject(new GoalDraftError('PI Agent 调用失败，请检查模型认证和服务状态。', 502));
        }
        return;
      }
      resolve(stdout);
    });
    let partial = '';
    let previous = '';
    child.stdout?.on('data', (chunk: string) => {
      partial += chunk;
      const match = partial.match(/"reply"\s*:\s*"((?:[^"\\]|\\[\s\S])*)/);
      if (!match) return;
      let raw = match[1];
      while (raw) {
        try {
          const reply = JSON.parse(`"${raw}"`) as string;
          if (reply !== previous) { previous = reply; onReply?.(reply); }
          break;
        } catch { raw = raw.slice(0, -1); }
      }
    });
    child.stdin?.end();
  });
}

function parseAgentResult(stdout: string): GoalDraftAgentResult {
  let content = stdout.trim();
  const fenced = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) content = fenced[1];
  let result: unknown;
  try {
    result = JSON.parse(content);
  } catch {
    throw new GoalDraftError('PI Agent 必须只返回一个 JSON 对象。', 502);
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new GoalDraftError('PI Agent 返回格式无效。', 502);
  }
  const body = result as Record<string, unknown>;
  if (typeof body.reply !== 'string' || !body.reply.trim() || !Object.hasOwn(body, 'draft')) {
    throw new GoalDraftError('PI Agent 必须返回 reply 和 draft。', 502);
  }
  const draft = body.draft && typeof body.draft === 'object' && !Array.isArray(body.draft)
    ? body.draft as Record<string, unknown>
    : {};
  const rawQuestions = draft.clarifyingQuestions ?? body.clarifyingQuestions;
  const parsedQuestions = Array.isArray(rawQuestions)
    ? rawQuestions.map(question => {
      if (typeof question === 'string') return question.trim() || null;
      if (!question || typeof question !== 'object' || Array.isArray(question)) return null;
      const record = question as Record<string, unknown>;
      return typeof record.question === 'string' ? record.question.trim() || null : null;
    })
    : null;
  if (!parsedQuestions) throw new GoalDraftError('PI Agent 必须返回待澄清问题列表。', 502);
  if (parsedQuestions.some(question => question === null)) {
    throw new GoalDraftError('PI Agent 的澄清问题列表含无法识别或为空的条目。', 502);
  }
  const questions = parsedQuestions as string[];

  const rawConstraints = draft.constraints;
  let constraints: GoalDraftProposal['constraints'];
  if (rawConstraints === undefined) {
    constraints = undefined;
  } else if (Array.isArray(rawConstraints)) {
    const items = rawConstraints.map(item => {
      if (typeof item === 'string') return item.trim() || null;
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const record = item as Record<string, unknown>;
        const keys = Object.keys(record);
        if (keys.length !== 1 || !['item', 'description', 'text'].includes(keys[0])) return null;
        const value = record[keys[0]];
        return typeof value === 'string' && value.trim() ? value.trim() : null;
      }
      return null;
    });
    if (items.some(item => item === null)) throw new GoalDraftError('PI Agent 的约束列表含无法识别或为空的条目。', 502);
    constraints = {
      status: 'needs_clarification',
      items: items as string[],
    };
  } else if (rawConstraints && typeof rawConstraints === 'object') {
    const record = rawConstraints as Record<string, unknown>;
    if (record.status !== undefined && record.status !== 'confirmed' && record.status !== 'needs_clarification') {
      throw new GoalDraftError('PI Agent 返回了无法识别的约束状态。', 502);
    }
    const supportedFields = new Set(['status', 'items', 'must', 'prefer', 'avoid']);
    if (Object.keys(record).some(key => !supportedFields.has(key))) {
      throw new GoalDraftError('PI Agent 的约束对象含无法识别的字段。', 502);
    }
    if (!['items', 'must', 'prefer', 'avoid'].some(field => Object.hasOwn(record, field))) {
      throw new GoalDraftError('PI Agent 的约束对象缺少约束内容字段。', 502);
    }
    const items: string[] = [];
    if (record.items !== undefined) {
      if (!Array.isArray(record.items)) throw new GoalDraftError('PI Agent 的约束项必须是列表。', 502);
      const values = record.items.map(item => typeof item === 'string' && item.trim() ? item.trim() : null);
      if (values.some(item => item === null)) throw new GoalDraftError('PI Agent 的约束项含无法识别或为空的条目。', 502);
      items.push(...values as string[]);
    }
    for (const field of ['must', 'prefer', 'avoid'] as const) {
      const group = record[field];
      if (group === undefined) continue;
      if (!Array.isArray(group)) throw new GoalDraftError(`PI Agent 的 ${field} 约束必须是列表。`, 502);
      const values = group.map(item => typeof item === 'string' && item.trim() ? item.trim() : null);
      if (values.some(item => item === null)) throw new GoalDraftError(`PI Agent 的 ${field} 约束含无法识别或为空的条目。`, 502);
      items.push(...(values as string[]).map(item => `${field}: ${item}`));
    }
    constraints = {
      status: record.status === 'confirmed' ? 'confirmed' : 'needs_clarification',
      items,
    };
  } else {
    throw new GoalDraftError('PI Agent 返回的约束格式无法识别。', 502);
  }

  const attributes = Array.isArray(draft.attributes)
    ? draft.attributes.map(attribute => {
      if (!attribute || typeof attribute !== 'object' || Array.isArray(attribute)) return attribute;
      const record = attribute as Record<string, unknown>;
      const name = typeof record.name === 'string' ? record.name : '';
      const description = typeof record.description === 'string'
        ? record.description
        : typeof record.value === 'string'
          ? `${name}：${record.value}`
          : name;
      return { name, description };
    })
    : draft.attributes;

  try {
    const proposalInput = {
      ...draft,
      ...(body.draft === null ? {} : { attributes }),
      ...(constraints === undefined ? {} : { constraints }),
      clarifyingQuestions: questions,
    };
    return {
      reply: body.reply.trim(),
      draft: validateGoalDraftProposal(proposalInput),
    };
  } catch {
    throw new GoalDraftError('PI Agent 返回的目标草稿格式无效。', 502);
  }
}

export async function proposeGoalDraft(input: {
  message: string;
  transcript: Array<{ role: 'user' | 'assistant'; message: string }>;
  currentDraft: Omit<GoalDraftV2, 'transcript' | 'updatedAt' | 'state' | 'confirmedGoalId'> | null;
}, onReply?: (reply: string) => void): Promise<GoalDraftAgentResult> {
  return parseAgentResult(await runPi(promptFor(input), onReply));
}
