import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
const runPi = vi.hoisted(() => vi.fn());
vi.mock('../lib/pi-runner', () => ({ runPi }));
import { createSession, registerUser, SESSION_COOKIE } from '../lib/auth';
import { getPiConfig } from '../lib/pi-config';
import { openDatabase } from '../lib/store';
import { runWithUser } from '../lib/user-context';
import { GET, POST } from '../app/api/pi-config/route';

let directory: string;
let token: string;
const user = { id: '', username: 'alice' };
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'by-pi-config-'));
  process.env.BUILDYOURSELF_DB = join(directory, 'db.sqlite');
  const registered = registerUser('alice', 'password-one');
  Object.assign(user, registered);
  token = createSession(user.id).token;
  const db = openDatabase();
  db.prepare("UPDATE users SET service_unlocked=1,service_unlocked_at=? WHERE id=?").run(new Date().toISOString(), user.id);
  db.close();
  runPi.mockReset().mockResolvedValue('OK');
});
afterEach(() => { delete process.env.BUILDYOURSELF_DB; rmSync(directory, { recursive: true, force: true }); });
function request(body?: unknown) {
  return new Request('http://localhost/api/pi-config', { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie: `${SESSION_COOKIE}=${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

describe('PI configuration API', () => {
  it('validates all inputs before contacting the model', async () => {
    for (const body of [
      { baseUrl: 'file:///tmp/model', model: 'm', apiKey: 'key' },
      { baseUrl: 'https://model.example/v1', model: ' ', apiKey: 'key' },
      { baseUrl: 'https://model.example/v1', model: 'm', apiKey: '' },
    ]) {
      try { await POST(request(body)); throw new Error('expected validation failure'); }
      catch (error) { expect(error).toMatchObject({ status: 400 }); }
    }
    expect(runPi).not.toHaveBeenCalled();
    expect(runWithUser(user, () => getPiConfig())).toBeUndefined();
  });

  it('does not save invalid credentials or failed model probes', async () => {
    await POST(request({ baseUrl: 'https://model.example/v1', model: 'model-a', apiKey: 'sk-secret-key' }));
    const saved = runWithUser(user, () => getPiConfig())!;
    expect(saved).toEqual({ baseUrl: 'https://model.example/v1', model: 'model-a', apiKey: 'sk-secret-key' });
    runPi.mockRejectedValue(new Error('unauthorized'));
    const failure = POST(request({ baseUrl: 'https://other.example/v1', model: 'model-b', apiKey: 'bad-key' }));
    await expect(failure).rejects.toThrow('模型验证失败');
    expect(runWithUser(user, () => getPiConfig())).toEqual(saved);
  });

  it('reuses a saved key when blank and returns only masked config on GET', async () => {
    await POST(request({ baseUrl: 'https://model.example/v1', model: 'model-a', apiKey: 'sk-secret-key' }));
    const response = await GET(request());
    const body = await response.json();
    expect(body).toMatchObject({ configured: true, baseUrl: 'https://model.example/v1', model: 'model-a', apiKeyPreview: 'sk-••••key' });
    expect(JSON.stringify(body)).not.toContain('sk-secret-key');
    expect((await POST(request({ baseUrl: 'https://other.example/v1', model: 'model-b', apiKey: '' }))).status).toBe(200);
    expect(runWithUser(user, () => getPiConfig())).toEqual({ baseUrl: 'https://other.example/v1', model: 'model-b', apiKey: 'sk-secret-key' });
  });
});
