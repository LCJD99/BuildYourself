import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './store';
import { currentUserId, runWithUser, type RequestUser } from './user-context';

export const SESSION_COOKIE = 'buildyourself_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
export class AuthError extends Error {
  constructor(message: string, readonly status = 401) { super(message); }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function usersDb<T>(operation: (db: DatabaseSync) => T): T {
  const db = openDatabase();
  try { return operation(db); } finally { db.close(); }
}

export function createSession(userId: string): { token: string; maxAge: number } {
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  usersDb(db => db.prepare('INSERT INTO user_sessions VALUES (?,?,?,?)').run(
    hashToken(token), userId, now.toISOString(), new Date(now.getTime() + SESSION_MAX_AGE * 1000).toISOString(),
  ));
  return { token, maxAge: SESSION_MAX_AGE };
}

export function destroySession(token: string): void {
  usersDb(db => db.prepare('DELETE FROM user_sessions WHERE token_hash=?').run(hashToken(token)));
}

export function authenticateRequest(request: Request): RequestUser | null {
  const token = request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return usersDb(db => {
    const row = db.prepare(`SELECT u.id,u.username,s.expires_at FROM user_sessions s
      JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(hashToken(token)) as
      { id: string; username: string; expires_at: string } | undefined;
    return row && Date.parse(row.expires_at) > Date.now() ? { id: row.id, username: row.username } : null;
  });
}

export async function requireApiUser(request: Request): Promise<RequestUser> {
  const user = authenticateRequest(request);
  if (!user) throw new AuthError('请先登录后再继续。');
  return user;
}

export async function requirePageUser(): Promise<RequestUser> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) throw new AuthError('请先登录后再继续。');
  const user = authenticateRequest(new Request('http://localhost', { headers: { cookie: `${SESSION_COOKIE}=${token}` } }));
  if (!user) throw new AuthError('登录已过期，请重新登录。');
  return user;
}

function isUniqueUsernameError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { errcode?: number }).errcode;
  return code === 2067 || error.message.includes('UNIQUE constraint failed');
}

export function registerUser(username: unknown, password: unknown): RequestUser {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_\u4e00-\u9fa5-]{2,32}$/.test(username.trim())) {
    throw new AuthError('用户名需为 2–32 位中文、字母、数字、下划线或连字符。', 400);
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AuthError('密码长度需为 8–128 位。', 400);
  }
  const id = randomBytes(16).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const passwordHash = `scrypt:${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
  const createdAt = new Date().toISOString();
  usersDb(db => {
    try {
      db.prepare('INSERT INTO users (id,username,password_hash,created_at) VALUES (?,?,?,?)')
        .run(id, username.trim(), passwordHash, createdAt);
    } catch (error) {
      if (isUniqueUsernameError(error)) {
        throw new AuthError('该用户名已被注册，请直接登录或更换用户名。', 409);
      }
      throw error;
    }
  });
  return { id, username: username.trim() };
}

export function loginUser(username: unknown, password: unknown): RequestUser {
  if (typeof username !== 'string' || typeof password !== 'string') throw new AuthError('请输入用户名和密码。', 400);
  const row = usersDb(db => db.prepare('SELECT id,username,password_hash FROM users WHERE username=?').get(username.trim()) as
    { id: string; username: string; password_hash: string } | undefined);
  const [scheme, salt, expected] = row?.password_hash.split(':') ?? [];
  const actual = salt ? scryptSync(password, salt, 64) : Buffer.alloc(64);
  const expectedBuffer = expected ? Buffer.from(expected, 'hex') : Buffer.alloc(64);
  if (!row || scheme !== 'scrypt' || expectedBuffer.length !== actual.length || !timingSafeEqual(actual, expectedBuffer)) {
    throw new AuthError('用户名或密码不正确。');
  }
  return { id: row.id, username: row.username };
}

export async function setSessionCookie(token: string, maxAge: number): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) destroySession(token);
  jar.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
