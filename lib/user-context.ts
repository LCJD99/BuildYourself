import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestUser = { id: string; username: string };

const storage = new AsyncLocalStorage<RequestUser>();

export function runWithUser<T>(user: RequestUser, operation: () => T): T {
  return storage.run(user, operation);
}

export function currentUserId(): string {
  const user = storage.getStore();
  if (!user) throw new Error('缺少登录用户上下文');
  return user.id;
}
