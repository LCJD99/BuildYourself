import { apiError } from '../api-error';
import { serviceAuthenticated } from '../../../../lib/api-auth';
import { createWeeklyReview } from '../../../../lib/weekly-reviews-v2';

export const dynamic = 'force-dynamic';

export const POST = serviceAuthenticated(async function POST(request: Request) {
  try {
    const body = await request.json() as { weekStart?: unknown };
    return Response.json(await createWeeklyReview({ weekStart: body?.weekStart }), { status: 201 });
  } catch (error) { return apiError(error, '无法生成周复盘总结'); }
});
