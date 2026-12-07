import { deleteGoalDraft, getGoalDraft, getGoalDraftValidation } from '../../../../../lib/goal-drafts-v2';
import { apiError } from '../../api-error';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const draft = getGoalDraft(id);
    return Response.json({ draft, validation: getGoalDraftValidation(draft) });
  } catch (error) {
    return apiError(error, '无法读取目标草稿');
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return Response.json(deleteGoalDraft(id));
  } catch (error) {
    return apiError(error, '无法清除目标草稿');
  }
}
