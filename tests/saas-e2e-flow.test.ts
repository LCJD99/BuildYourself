import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = vi.hoisted(() => ({ cookie: '', options: {} as Record<string, unknown>, runPi: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({
  get: (name: string) => name === 'buildyourself_session' && state.cookie ? { value: state.cookie } : undefined,
  set: (name: string, value: string, options: Record<string, unknown>) => { if (name === 'buildyourself_session') { state.cookie = value; state.options = options; } },
}) }));
vi.mock('../lib/pi-runner', () => ({ runPi: state.runPi }));
vi.mock('alipay-sdk', () => ({ AlipaySdk: class {
  checkNotifySignV2(params: Record<string, string>) { return params.sign === 'valid'; }
  pageExec() { return '<form action="https://alipay.example/gateway">alipay.trade.page.pay</form>'; }
  exec() { return Promise.resolve({ code: '40004' }); }
} }));

import { createSession, registerUser, SESSION_COOKIE } from '../lib/auth';
import { getPiConfig } from '../lib/pi-config';
import { openDatabase } from '../lib/store';
import { runWithUser } from '../lib/user-context';
import { POST as register } from '../app/api/auth/register/route';
import { GET as me } from '../app/api/auth/me/route';
import { POST as checkout } from '../app/api/payments/checkout/route';
import { POST as notify } from '../app/api/payments/notify/route';
import { GET as savePiConfig } from '../app/api/pi-config/route';
import { POST as createPiConfig } from '../app/api/pi-config/route';
import { GET as listGoals } from '../app/api/v2/goals/route';
import { POST as createDraft } from '../app/api/v2/goal-drafts/route';
import { POST as confirmDraft } from '../app/api/v2/goal-drafts/[id]/confirm/route';

vi.mock('../lib/goal-draft-agent', () => ({ proposeGoalDraft: vi.fn(async () => ({ reply: '目标已准备好。', draft: {
  title: '学习英语', description: '完成英文项目介绍。', constraints: { status: 'confirmed', items: [] },
  attributes: [{ name: '口语', description: '表达清晰' }], clarifyingQuestions: [],
} })) }));
vi.mock('../lib/weekly-plan-agent', () => ({ proposeWeeklyPlan: vi.fn(async ({ weekStart, goals }: { weekStart: string; goals: Array<{ id: string; attributes: Array<{ id: string }> }> }) => ({ reply: '规划已生成。', actions: [{
  operation: 'add', title: '练习介绍', description: '练习一段项目介绍', date: weekStart,
  goalIds: goals.map(goal => goal.id), attributeIds: goals.flatMap(goal => goal.attributes.map(attribute => attribute.id)),
}] })) }));

const directory = mkdtempSync(join(tmpdir(), 'by-saas-e2e-'));
let currentToken = '';
const request = (path: string, method = 'GET', body?: unknown) => new Request(`http://localhost${path}`, {
  method, headers: { 'content-type': 'application/json', ...(currentToken ? { cookie: `${SESSION_COOKIE}=${currentToken}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

beforeEach(() => {
  process.env.BUILDYOURSELF_DB = join(directory, `${Date.now()}-${Math.random()}.sqlite`);
  process.env.ALIPAY_BASE_URL = 'http://localhost';
  process.env.ALIPAY_MODE = 'sandbox';
  process.env.ALIPAY_SELLER_ID = 'seller';
  process.env.ALIPAY_SANDBOX_CONFIG = join(directory, 'sandbox.json');
  state.cookie = ''; state.options = {};
  state.runPi.mockReset().mockResolvedValue('OK');
  rmSync(process.env.ALIPAY_SANDBOX_CONFIG, { force: true });
  writeFileSync(process.env.ALIPAY_SANDBOX_CONFIG, JSON.stringify({ appIds: [{ appId: 'app', appPrivatePkcsKey: 'test', alipayPublicKey: 'test' }] }));
});
afterEach(() => { for (const key of ['BUILDYOURSELF_DB', 'ALIPAY_BASE_URL', 'ALIPAY_MODE', 'ALIPAY_SELLER_ID', 'ALIPAY_SANDBOX_CONFIG']) delete process.env[key]; });
afterAll(() => rmSync(directory, { recursive: true, force: true }));
async function goalsAs(userId: string) {
  return import('../lib/goal-drafts-v2').then(({ listEnabledGoals }) => runWithUser({ id: userId, username: 'other' }, () => Response.json({ goals: listEnabledGoals() })));
}

describe('login, purchase, configuration and V2 end-to-end flow', () => {
  it('gates access, persists purchase, verifies PI and permits the isolated user workspace', async () => {
    const registration = await register(request('/api/auth/register', 'POST', { username: 'alice', password: 'password-one' }));
    expect(registration.status).toBe(201);
    currentToken = state.cookie;
    expect(await (await me(request('/api/auth/me'))).json()).toMatchObject({ hasService: false, hasPiConfig: false });
    expect((await listGoals(request('/api/v2/goals'))).status).toBe(403);
    expect((await listGoals(new Request('http://localhost/api/v2/goals'))).status).toBe(401);
    expect(state.runPi).not.toHaveBeenCalled();
    expect((await savePiConfig(request('/api/pi-config'))).status).toBe(403);

    const checkoutResponse = await checkout(new Request('http://localhost/api/payments/checkout', { method: 'POST', headers: { origin: 'http://localhost', cookie: `${SESSION_COOKIE}=${currentToken}`, 'content-type': 'application/x-www-form-urlencoded' } }));
    expect(checkoutResponse.status).toBe(200);
    expect(await checkoutResponse.text()).toContain('alipay.trade.page.pay');
    const db = openDatabase();
    const order = db.prepare("SELECT id,amount FROM payment_orders WHERE user_id=(SELECT id FROM users WHERE username='alice')").get() as { id: string; amount: string };
    expect(order).toMatchObject({ id: expect.stringMatching(/^[a-f0-9]{32}$/), amount: '0.01' });
    db.close();
    const params = new URLSearchParams({ notify_id: 'event-e2e', trade_no: 'trade-e2e', app_id: 'app', seller_id: 'seller', out_trade_no: order.id, total_amount: '0.01', trade_status: 'TRADE_SUCCESS' });
    params.set('sign', 'valid');
    expect((await notify(new Request('http://localhost/api/payments/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: params.toString() }))).status).toBe(200);
    expect(await (await me(request('/api/auth/me'))).json()).toMatchObject({ hasService: true, hasPiConfig: false });
    expect((await listGoals(request('/api/v2/goals'))).status).toBe(200);

    const configured = await createPiConfig(request('/api/pi-config', 'POST', { baseUrl: 'https://model.example/v1', model: 'user-model', apiKey: 'user-secret-key' }));
    expect(configured.status).toBe(200);
    expect(state.runPi).toHaveBeenCalledWith({ baseUrl: 'https://model.example/v1', model: 'user-model', apiKey: 'user-secret-key' }, '请只回答 OK。', expect.any(String));
    const currentUser = registerUser('bob', 'password-one');
    expect(runWithUser({ id: currentUser.id, username: currentUser.username }, () => getPiConfig())).toBeUndefined();
    const masked = await savePiConfig(request('/api/pi-config'));
    expect(await masked.json()).toMatchObject({ configured: true, model: 'user-model' });

    const draftResponse = await createDraft(request('/api/v2/goal-drafts', 'POST', { message: '我想学英语' }));
    expect(draftResponse.status).toBe(201);
    const { draft } = await draftResponse.json();
    const confirmed = await confirmDraft(request(`/api/v2/goal-drafts/${draft.id}/confirm`, 'POST', { revision: draft.revision }), { params: Promise.resolve({ id: draft.id }) });
    expect(confirmed.status).toBe(201);
    expect((await (await listGoals(request('/api/v2/goals'))).json()).goals).toHaveLength(1);
    const isolated = await goalsAs(currentUser.id);
    expect((await isolated.json()).goals).toEqual([]);
  });
});
