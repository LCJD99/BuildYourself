import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cookieState = vi.hoisted(() => ({ token: '', maxAge: 0, options: {} as Record<string, unknown> }));
vi.mock('next/headers', () => ({ cookies: async () => ({
  get: () => cookieState.token ? { value: cookieState.token } : undefined,
  set: (_name: string, token: string, options: Record<string, unknown>) => { cookieState.token = token; cookieState.maxAge = options.maxAge as number; cookieState.options = options; },
}) }));

import { DatabaseSync } from 'node:sqlite';
import { authenticateRequest, clearSessionCookie, loginUser, registerUser, SESSION_COOKIE, setSessionCookie } from '../lib/auth';
import { createSession } from '../lib/auth';
import { openDatabase } from '../lib/store';
import { POST as register } from '../app/api/auth/register/route';
import { POST as login } from '../app/api/auth/login/route';
import { GET as me } from '../app/api/auth/me/route';
import { POST as logout } from '../app/api/auth/logout/route';

let directory: string;
const request = (path: string, method = 'GET', body?: unknown, authenticated = true) => new Request(`http://localhost${path}`, {
  method,
  headers: { 'content-type': 'application/json', ...(authenticated && cookieState.token ? { cookie: `${SESSION_COOKIE}=${cookieState.token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'by-auth-'));
  process.env.BUILDYOURSELF_DB = join(directory, 'db.sqlite');
  cookieState.token = ''; cookieState.maxAge = 0; cookieState.options = {};
});
afterEach(() => { delete process.env.BUILDYOURSELF_DB; rmSync(directory, { recursive: true, force: true }); });

describe('SaaS authentication', () => {
  it('registers with unique salts and rejects invalid credentials', async () => {
    const first = await register(request('/api/auth/register', 'POST', { username: 'alice', password: 'password-one' }, false));
    const second = await register(request('/api/auth/register', 'POST', { username: 'bob', password: 'password-one' }, false));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(cookieState.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
    expect(cookieState.token).toMatch(/^[a-f0-9]{64}$/);
    const db = openDatabase();
    const rows = db.prepare('SELECT username,password_hash FROM users ORDER BY username').all() as Array<{ username: string; password_hash: string }>;
    db.close();
    expect(rows[0].password_hash).not.toBe(rows[1].password_hash);
    expect(rows[0].password_hash).not.toContain('password-one');
    await expect(register(request('/api/auth/register', 'POST', { username: 'alice', password: 'password-two' }, false))).resolves.toMatchObject({ status: 409 });
    expect(() => loginUser('alice', 'wrong-password')).toThrow('用户名或密码不正确');
    expect(() => loginUser('missing', 'password-one')).toThrow('用户名或密码不正确');
  });

  it('creates, reads and deletes server sessions, including cookie logout', async () => {
    const user = registerUser('alice', 'password-one');
    const { token } = createSession(user.id);
    expect(authenticateRequest(request('/api/auth/me', 'GET', undefined, false))).toBeNull();
    const authenticated = new Request('http://localhost/api/auth/me', { headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    expect(authenticateRequest(authenticated)).toEqual(user);
    cookieState.token = token;
    expect((await me(request('/api/auth/me'))).status).toBe(200);
    await clearSessionCookie();
    expect(cookieState.maxAge).toBe(0);
    expect(authenticateRequest(authenticated)).toBeNull();
    await expect(me(request('/api/auth/me'))).resolves.toMatchObject({ status: 401 });
  });

  it('reports purchase and masked PI state without exposing secrets', async () => {
    const response = await register(request('/api/auth/register', 'POST', { username: 'alice', password: 'password-one' }, false));
    expect(response.status).toBe(201);
    let state = await me(request('/api/auth/me'));
    expect(await state.json()).toMatchObject({ user: { username: 'alice' }, hasService: false, hasPiConfig: false, piConfig: { configured: false } });
    const db = openDatabase();
    db.prepare("UPDATE users SET service_unlocked=1,service_unlocked_at=? WHERE username='alice'").run(new Date().toISOString());
    const userId = (db.prepare("SELECT id FROM users WHERE username='alice'").get() as { id: string }).id;
    db.prepare("INSERT INTO user_pi_configs VALUES (?,'https://model.example/v1','my-model','sk-secret-value',?,?)").run(userId, new Date().toISOString(), new Date().toISOString());
    db.close();
    state = await me(request('/api/auth/me'));
    const body = await state.json();
    expect(body).toMatchObject({ hasService: true, hasPiConfig: true, piConfig: { configured: true, baseUrl: 'https://model.example/v1', model: 'my-model', apiKeyPreview: 'sk-••••lue' } });
    expect(JSON.stringify(body)).not.toContain('sk-secret-value');
  });

  it('logs in and clears the session through the HTTP endpoints', async () => {
    registerUser('alice', 'password-one');
    const response = await login(request('/api/auth/login', 'POST', { username: 'alice', password: 'password-one' }, false));
    expect(response.status).toBe(200);
    expect(cookieState.token).toMatch(/^[a-f0-9]{64}$/);
    await setSessionCookie(cookieState.token, cookieState.maxAge);
    expect((await logout()).status).toBe(200);
    expect(cookieState.token).toBe('');
  });

  it('migrates legacy single-user tables including v2_goals REFERENCES and allows new registration', async () => {
    const db = new DatabaseSync(process.env.BUILDYOURSELF_DB!);
    db.exec(`
      CREATE TABLE v2_goal_drafts (
        id TEXT PRIMARY KEY, revision INTEGER NOT NULL, source_intent TEXT NOT NULL,
        title TEXT NOT NULL, description TEXT NOT NULL, constraints_json TEXT NOT NULL,
        attributes_json TEXT NOT NULL, clarifying_questions_json TEXT NOT NULL, transcript_json TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('draft', 'confirmed')),
        confirmed_goal_id TEXT, confirmed_revision INTEGER, updated_at TEXT NOT NULL
      );
      CREATE TABLE v2_goals (
        id TEXT PRIMARY KEY,
        source_draft_id TEXT NOT NULL UNIQUE REFERENCES v2_goal_drafts(id),
        source_intent TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
        constraints_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE v2_weekly_reviews (
        id TEXT NOT NULL, week_start TEXT PRIMARY KEY,
        status TEXT NOT NULL CHECK (status IN ('awaiting_feedback', 'draft_generated')),
        summary TEXT NOT NULL, week_feedback TEXT, next_week_feedback TEXT,
        next_week_start TEXT NOT NULL, plan_id TEXT, revision INTEGER,
        request_id TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
    `);
    db.close();

    const response = await register(request('/api/auth/register', 'POST', { username: 'migrated-user', password: 'password-one' }, false));
    expect(response.status).toBe(201);
  });
});
