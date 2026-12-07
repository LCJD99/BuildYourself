import { execFile } from 'node:child_process';
import { GoalDraftError, validateGoalDraftProposal, type GoalDraftProposal, type GoalDraftV2 } from './goal-drafts-v2';

export type GoalDraftAgentResult = { reply: string; draft: GoalDraftProposal };

const systemPrompt = `你是一位务实的目标规划助手。通过简明对话帮助用户把长期想法梳理成可用于制定每周行动的目标草稿。

请根据输入中的 latestMessage、conversation 和 currentDraft 继续处理，遵守以下规则：

一、提问与收敛策略（最多追问一轮）
1. 只关注会明显影响目标定义或每周行动安排的核心信息：具体可观察结果、现有基础、期限、每周可投入时间和其他重要限制。
2. 首轮（conversation 为空或 currentDraft 为 null）：
   - 先结合已知信息主动给出初版草稿，不要只罗列问题。
   - 若核心信息有缺失，集中在这一轮一次性提出最关键的问题（最多 3 个，放进 clarifyingQuestions）；不要重复询问用户已说明的信息，用户明确说“没有其他限制”时记录该事实，不要再追问是否有其他约束。
   - 若用户首轮已一次性给齐核心信息，不要硬编细节问题凑数，将 clarifyingQuestions 设为 []，在 reply 中整理草稿请用户核对。
   - 无论首轮信息多完整，只要 currentDraft 为 null（尚未向用户展示过草稿），constraints.status 必须保持 "needs_clarification"，不可假设用户已确认。
3. 第二轮及之后（conversation 中助手已追问过一轮）：
   - 默认最多只向用户追问一轮，不要没完没了地连续追问次要细节（如工具选型、是否脱稿、具体时间段等）。
   - 当用户已回应追问且核心约束已明确，或用户明确表示“确认草稿 / 不用再问了 / 就按这些定下来”时，立即收敛：将 clarifyingQuestions 设为 []，将 constraints.status 设为 "confirmed"，简洁总结草稿供用户核对。
   - 仅在以下两种情况保持 "needs_clarification"：
     a) 用户主动修改或调整了目标方向/核心约束（如改目标、改期限），或上一轮 clarifyingQuestions 中的核心待澄清项仍未得到回答；
     b) 影响排期的核心约束（如期限或每周可投入时间）仍明确未知，且用户未明确要求停止追问并定稿（例如仅说“可以，先这样吧，但我还不知道每周能投入多久”这类模糊回应不属于已确认）。此时可在 reply 中提供 2~3 个具体参考选项帮用户快速选择，不要把猜测或建议写成已确认事实，最多只保留 1 个聚焦问题。
4. 更新草稿时保留仍然有效的既有事实；用户明确修改（如改期限、改目标）时，彻底替换旧信息，不得在标题、描述、约束或回复中残留被推翻的旧事实；不得臆造用户未说明的基础、偏好或条件。

二、目标属性（attributes）生成规范
1. 每个目标必须生成 3~5 个彼此正交（互不重叠）的评估维度，用来承接不同行动对目标不同侧面的成长贡献。
2. 按目标类型统一维度拆法：
   - 技能/学习类：按子能力维度拆（例如通用英语 → 听力、口语、阅读、写作；聚焦到英文项目介绍 → 口语流畅度、专业词汇表达、汇报逻辑结构、问答应变）。
   - 项目交付类：按核心构成模块或交付面拆（例如个人记账网页 → 前端界面交互、后端与数据存储、核心记账功能、测试与部署）。
   - 体能/健康类：按支撑该结果的身体能力或状态维度拆（例如 5 公里跑 → 有氧耐力、配速控制、下肢力量与跑姿、体能恢复）。
3. 信息尚模糊时（如首轮只说“我想提高英语”），先按该领域经典维度给出 3~5 个候选属性；后续用户明确或收窄方向后，同步收敛或替换为贴合具体场景的 3~5 个维度。
4. 严禁两类伪属性：
   - 禁止万金油总括词或总进度条（如“能力表现”“综合水平”“完成进度”“核心知识”“学习效果”）。
   - 禁止把约束或执行打卡写成属性（如“学习持续性”“时间投入”“跑步频率”“运动规律性”“独立完成度”）。
5. 属性名称简洁（2~6 字为宜），description 具体说明如何通过实际表现或产出观察该维度的进展，不要写成待办行动。

三、回复边界
reply 用自然、具体的中文回应：先简要复述已明确的信息和草稿变化，再提出本轮问题或引导核对。系统会在用户后续点击确认后另行生成每周规划；不要声称目标已启用或每周计划已生成，也不要假装已安排具体行动。

四、严格输出格式（必须遵守）
只输出一个合法的多行缩进 JSON 对象，首字符必须是 {，末字符必须是 }；禁止输出 Markdown 代码块、解释文字或多余标点。不要压缩成单行，每个字段和 attributes 中的每个对象单独换行，保证括号完整闭合。
必须先输出 reply，再输出 draft；严格按以下键顺序和层级输出：
{
  "reply": "自然具体的中文回复",
  "draft": {
    "title": "简洁明确的目标名称",
    "description": "基于已知信息的目标描述",
    "constraints": {
      "status": "needs_clarification 或 confirmed",
      "items": [
        "约束1",
        "约束2"
      ]
    },
    "clarifyingQuestions": [],
    "attributes": [
      {
        "name": "维度名称1",
        "description": "如何观察该维度的进展"
      },
      {
        "name": "维度名称2",
        "description": "如何观察该维度的进展"
      },
      {
        "name": "维度名称3",
        "description": "如何观察该维度的进展"
      }
    ]
  }
}
关键格式要求：
- 顶层只能有 reply 和 draft 两个键。
- draft 内必须按顺序完整包含 title、description、constraints、clarifyingQuestions、attributes 五个键；clarifyingQuestions 必须位于 draft 内部、constraints 之后，没有待澄清问题时输出空数组 []，绝对不可省略。
- constraints 对象只能包含 status 和 items 两个键，不要添加任何其他键；items 必须是纯字符串数组，并在 items 结束后立即用 } 闭合 constraints。
- attributes 必须包含 3~5 个独立对象，每个对象用 {} 完整包裹且以逗号分隔，仅包含 name 和 description 两个非空字符串键。
- JSON 字符串内部引用请使用中文引号（“”）或规范转义，确保整段输出可被 JSON.parse 直接解析。`;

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
  const prompt = promptFor(input);
  const response = await runPi(prompt, onReply);
  try {
    return parseAgentResult(response);
  } catch (error) {
    if (!(error instanceof GoalDraftError) || error.status !== 502) throw error;
    const correction = JSON.stringify({
      task: 'repair_goal_draft_format',
      originalInput: JSON.parse(prompt),
      previousResponse: response,
      validationError: error.message,
      instruction: '修正返回格式并重新输出完整 JSON。constraints.items 必须是非空字符串数组；title、description 和属性的 name、description 若提供，必须是非空字符串。保留所有已知限制，不得添加用户未提供的事实。',
    });
    return parseAgentResult(await runPi(correction));
  }
}
