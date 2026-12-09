import { apiError } from '../../api-error';
import { serviceAuthenticated } from '../../../../../lib/api-auth';
import { getActionFeedback } from '../../../../../lib/action-feedback-v2';

export const dynamic = 'force-dynamic';

export const GET = serviceAuthenticated(async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(getActionFeedback((await context.params).id));
  } catch (error) {
    return apiError(error, '无法读取行动反馈');
  }
});
