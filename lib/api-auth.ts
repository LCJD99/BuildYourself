import { AuthError } from './auth';
import { GoalDraftError } from './goal-drafts-v2';
import { requireApiUser } from './auth';
import { runWithUser } from './user-context';
import { PiConfigError } from './pi-errors';
import { requireService } from './pi-config';

export function authenticated<T extends unknown[]>(handler: (...args: T) => Response | Promise<Response>) {
  return async (...args: T): Promise<Response> => {
    try {
      return await runWithUser(await requireApiUser(args[0] as Request), () => handler(...args));
    } catch (error) {
      const status = error instanceof AuthError || error instanceof GoalDraftError || error instanceof PiConfigError ? error.status : 500;
      return Response.json({ error: error instanceof Error ? error.message : '服务暂时不可用' }, { status });
    }
  };
}

export function serviceAuthenticated<T extends unknown[]>(handler: (...args: T) => Response | Promise<Response>) {
  return authenticated(async (...args: T) => {
    requireService();
    return handler(...args);
  });
}
