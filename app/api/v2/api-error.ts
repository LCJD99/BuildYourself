import { GoalDraftError } from '../../../lib/goal-drafts-v2';
import { PiConfigError } from '../../../lib/pi-errors';

export function apiError(error: unknown, fallback: string) {
  if (error instanceof GoalDraftError || error instanceof PiConfigError) {
    return Response.json({ error: error.message, ...(error instanceof GoalDraftError && error.issues ? { issues: error.issues } : {}) }, { status: error.status });
  }
  return Response.json({ error: error instanceof Error ? error.message : fallback }, { status: 400 });
}
