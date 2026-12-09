import { apiError } from '../api-error';
import { serviceAuthenticated } from '../../../../lib/api-auth';
import { submitActionFeedback } from '../../../../lib/action-feedback-v2';

export const dynamic = 'force-dynamic';

export const POST = serviceAuthenticated(async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await submitActionFeedback({
      actionId: body?.actionId,
      message: body?.message,
      idempotencyKey: body?.idempotencyKey,
      performedOn: body?.performedOn,
    });
    return Response.json(result, { status: result.idempotent ? 200 : 201 });
  } catch (error) {
    return apiError(error, '无法保存行动反馈');
  }
});
