import { streamGoalDraft } from '../../../../lib/goal-draft-stream';
import { serviceAuthenticated } from '../../../../lib/api-auth';
import { GoalDraftError, createGoalDraft, getGoalDraftValidation } from '../../../../lib/goal-drafts-v2';
import { proposeGoalDraft } from '../../../../lib/goal-draft-agent';

export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  if (error instanceof GoalDraftError) {
    return Response.json({ error: error.message, ...(error.issues ? { issues: error.issues } : {}) }, { status: error.status });
  }
  return Response.json({ error: error instanceof Error ? error.message : '无法创建目标草稿' }, { status: 400 });
}

export const POST = serviceAuthenticated(async function POST(request: Request) {
  try {
    const body = await request.json() as { message?: unknown };
    if (typeof body.message !== 'string' || !body.message.trim()) {
      throw new GoalDraftError('请输入目标意图', 400);
    }
    const message = body.message.trim();
    const run = async (onReply?: (reply: string) => void) => {
    const response = await proposeGoalDraft({
      message,
      transcript: [{ role: 'user', message }],
      currentDraft: null,
    }, onReply);
    const draft = createGoalDraft(message, response.draft, response.reply);
    return { draft, reply: response.reply, validation: getGoalDraftValidation(draft) };
    };
    if (request.headers.get('accept')?.includes('application/x-ndjson')) return streamGoalDraft(run);
    return Response.json(await run(), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
