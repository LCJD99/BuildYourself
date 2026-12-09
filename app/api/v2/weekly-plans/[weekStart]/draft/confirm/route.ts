import { apiError } from '../../../../api-error';
import { serviceAuthenticated } from '../../../../../../../lib/api-auth';
import { confirmWeeklyPlanByWeekStart } from '../../../../../../../lib/weekly-plans-v2';

export const POST = serviceAuthenticated(async function POST(request: Request, context: { params: Promise<{ weekStart: string }> }) {
  try {
    const { weekStart } = await context.params;
    const body = await request.json() as { revision?: unknown };
    return Response.json(confirmWeeklyPlanByWeekStart(weekStart, body.revision));
  } catch (error) {
    return apiError(error, '无法确认每周规划');
  }
});
