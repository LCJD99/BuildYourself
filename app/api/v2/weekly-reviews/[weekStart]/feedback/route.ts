import { apiError } from '../../../api-error';
import { submitWeeklyReviewFeedback } from '../../../../../../lib/weekly-reviews-v2';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ weekStart: string }> }) {
  try {
    const [{ weekStart }, body] = await Promise.all([
      context.params,
      request.json() as Promise<{ weekFeedback?: unknown; nextWeekFeedback?: unknown; message?: unknown }>,
    ]);
    return Response.json(await submitWeeklyReviewFeedback(weekStart, {
      weekFeedback: body?.weekFeedback,
      nextWeekFeedback: body?.nextWeekFeedback,
      message: body?.message,
    }));
  } catch (error) { return apiError(error, '无法保存复盘意见并生成下周规划'); }
}
