import { apiError } from '../../../../api-error';
import { restoreWeeklyPlanDraftByWeekStart } from '../../../../../../../lib/weekly-plans-v2';

export async function POST(request: Request, context: { params: Promise<{ weekStart: string }> }) {
  try {
    const { weekStart } = await context.params;
    const body = await request.json() as { revision?: unknown };
    return Response.json(restoreWeeklyPlanDraftByWeekStart(weekStart, body.revision));
  } catch (error) {
    return apiError(error, '无法恢复每周规划版本');
  }
}
