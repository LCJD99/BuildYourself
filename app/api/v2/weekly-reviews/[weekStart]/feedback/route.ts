import { apiError } from '../../../api-error';
import { serviceAuthenticated } from '../../../../../../lib/api-auth';
import { submitWeeklyReviewFeedback } from '../../../../../../lib/weekly-reviews-v2';

export const dynamic = 'force-dynamic';

export const POST = serviceAuthenticated(async function POST(request: Request, context: { params: Promise<{ weekStart: string }> }) {
  try {
    const [{ weekStart }, body] = await Promise.all([
      context.params,
      request.json() as Promise<{ weekFeedback?: unknown; nextWeekFeedback?: unknown }>,
    ]);
    return Response.json(await submitWeeklyReviewFeedback(weekStart, {
      weekFeedback: body?.weekFeedback,
      nextWeekFeedback: body?.nextWeekFeedback,
    }));
  } catch (error) { return apiError(error, '无法保存复盘意见并生成下周规划'); }
});
