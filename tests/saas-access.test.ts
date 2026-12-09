import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
import { openDatabase } from '../lib/store';
import { createSession, registerUser, SESSION_COOKIE } from '../lib/auth';
import { GET as goals } from '../app/api/v2/goals/route';
import { POST as checkout } from '../app/api/payments/checkout/route';
import { GET as paymentStatus } from '../app/api/payments/status/route';
import { GET as piConfig } from '../app/api/pi-config/route';

let directory: string;
let token: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'by-access-'));
  process.env.BUILDYOURSELF_DB = join(directory, 'db.sqlite');
  token = createSession(registerUser('alice', 'password-one').id).token;
});
afterEach(() => { delete process.env.BUILDYOURSELF_DB; rmSync(directory, { recursive: true, force: true }); });
function request(path: string, method = 'GET') {
  return new Request(`http://localhost${path}`, { method, headers: { cookie: `${SESSION_COOKIE}=${token}` } });
}

describe('SaaS route authentication and service gates', () => {
  it('rejects unauthenticated V2, checkout, status and PI requests', async () => {
    const anonymous = new Request('http://localhost/api/v2/goals');
    for (const response of await Promise.all([
      goals(anonymous), checkout(new Request('http://localhost/api/payments/checkout', { method: 'POST' })),
      paymentStatus(new Request('http://localhost/api/payments/status')), piConfig(new Request('http://localhost/api/pi-config')),
    ])) expect(response.status).toBe(401);
  });

  it('blocks payment and PI operations until service unlock, then requires PI configuration', async () => {
    expect((await goals(request('/api/v2/goals'))).status).toBe(403);
    expect((await piConfig(request('/api/pi-config'))).status).toBe(403);
    const db = openDatabase();
    db.prepare("UPDATE users SET service_unlocked=1,service_unlocked_at=? WHERE username='alice'").run(new Date().toISOString());
    db.close();
    const config = await piConfig(request('/api/pi-config'));
    expect(config.status).toBe(200);
    expect(await config.json()).toMatchObject({ configured: false });
    expect((await goals(request('/api/v2/goals'))).status).toBe(200);
  });
});
