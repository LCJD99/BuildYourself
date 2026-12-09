import { listEnabledGoals } from '../../../../lib/goal-drafts-v2';
import { serviceAuthenticated } from '../../../../lib/api-auth';

export const dynamic = 'force-dynamic';

export const GET = serviceAuthenticated(async function GET(_request: Request) {
  return Response.json({ goals: listEnabledGoals() });
});
