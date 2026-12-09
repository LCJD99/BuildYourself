import { apiError } from '../../api-error';
import { serviceAuthenticated } from '../../../../../lib/api-auth';
import { getWeeklyPlanByWeekStart } from '../../../../../lib/weekly-plans-v2';

export const dynamic = 'force-dynamic';

export const GET = serviceAuthenticated(async function GET(_request: Request, context: { params: Promise<{ weekStart: string }> }) {
  try {
    const { weekStart } = await context.params;
    return Response.json(getWeeklyPlanByWeekStart(weekStart));
  } catch (error) {
    return apiError(error, '无法读取每周规划');
  }
});
