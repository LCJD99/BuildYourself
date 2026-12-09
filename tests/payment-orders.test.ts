import { runWithUser } from '../lib/user-context';
import { serviceUnlocked } from '../lib/pi-config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const mock = vi.hoisted(() => ({ result: { code: '40004' } as Record<string, string> }));
vi.mock('alipay-sdk', () => ({ AlipaySdk: class {
  checkNotifySignV2(params: Record<string, string>) { return params.sign === 'valid'; }
  exec() { return Promise.resolve(mock.result); }
} }));
import { createOrder, orderForToken, receiveNotification, reconcileOrder, reconcilePendingOrders } from '../lib/payment-orders';
import { openDatabase } from '../lib/store';

describe('payment orders', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'by-pay-'));
    process.env.BUILDYOURSELF_DB = join(dir, 'db.sqlite');
    process.env.ALIPAY_SANDBOX_CONFIG = join(dir, 'sandbox.json');
    process.env.ALIPAY_MODE = 'sandbox';
    process.env.ALIPAY_SELLER_ID = 'seller';
    mock.result = { code: '40004' };
    const db = openDatabase(); db.prepare("INSERT INTO users (id,username,password_hash,created_at) VALUES ('test-user','test-user','scrypt:x:00',?)").run(new Date().toISOString()); db.close();
    process.env.ALIPAY_PRICE = '0.01';
    writeFileSync(process.env.ALIPAY_SANDBOX_CONFIG, JSON.stringify({ appIds: [{ appId: 'app', appPrivatePkcsKey: 'test', alipayPublicKey: 'test' }] }));
  });
  afterEach(() => {
    for (const name of ['BUILDYOURSELF_DB', 'ALIPAY_SANDBOX_CONFIG', 'ALIPAY_MODE', 'ALIPAY_SELLER_ID']) delete process.env[name];
    rmSync(dir, { recursive: true, force: true });
  });
  it('reuses the same order and applies valid notifications idempotently', () => {
    const token = 'a'.repeat(64);
    const buyer = { id: 'test-user', username: 'test-user' };
    const order = runWithUser(buyer, () => createOrder('12.30', token));
    expect(runWithUser(buyer, () => createOrder('12.30', token).id)).toBe(order.id);
    const params = { notify_id: 'event', trade_no: 'trade', app_id: 'app', seller_id: 'seller', out_trade_no: order.id, total_amount: '12.30', trade_status: 'TRADE_SUCCESS', sign: 'valid' };
    expect(receiveNotification({ ...params, sign: 'invalid' })).toBe(false);
    expect(runWithUser(buyer, () => orderForToken(token)?.status)).toBe('pending');
    expect(receiveNotification({ ...params, out_biz_no: 'refund' })).toBe(true);
    expect(runWithUser(buyer, () => orderForToken(token)?.status)).toBe('pending');
    expect(receiveNotification(params)).toBe(true);
    expect(receiveNotification(params)).toBe(true);
    expect(runWithUser(buyer, () => orderForToken(token)?.status)).toBe('paid');
    expect(() => runWithUser(buyer, () => createOrder('12.30', token))).toThrow();
  });
  it('confirms a signed query that matches the persisted order, but rejects wrong amounts', async () => {
    const token = 'b'.repeat(64);
    const buyer = { id: 'test-user', username: 'test-user' };
    const created = runWithUser(buyer, () => createOrder('12.30', token));
    const order = runWithUser(buyer, () => orderForToken(token)!);
    mock.result = { code: '10000', out_trade_no: created.id, total_amount: '12.31', trade_status: 'TRADE_SUCCESS', trade_no: 'trade' };
    await expect(reconcileOrder(order)).rejects.toThrow();
    expect(runWithUser(buyer, () => orderForToken(token)?.status)).toBe('pending');
    mock.result = { ...mock.result, total_amount: '12.30' };
    expect((await reconcileOrder(order)).status).toBe('paid');
  });

  it('atomically and idempotently unlocks only the buyer through notifications, queries and reconciliation', async () => {
    const db = openDatabase();
    db.prepare("INSERT INTO users (id,username,password_hash,created_at) VALUES ('other-user','other-user','scrypt:x:00',?)").run(new Date().toISOString());
    db.close();
    const token = 'c'.repeat(64);
    const order = runWithUser({ id: 'test-user', username: 'test-user' }, () => createOrder('0.01', token));
    const params = { notify_id: 'event-zero', trade_no: 'trade-zero', app_id: 'app', seller_id: 'seller', out_trade_no: order.id, total_amount: '0.01', trade_status: 'TRADE_SUCCESS', sign: 'valid' };
    expect(receiveNotification(params)).toBe(true);
    expect(receiveNotification(params)).toBe(true);
    expect(runWithUser({ id: 'test-user', username: 'test-user' }, () => serviceUnlocked())).toBe(true);
    expect(runWithUser({ id: 'other-user', username: 'other-user' }, () => serviceUnlocked())).toBe(false);
    const afterNotification = new DatabaseSync(process.env.BUILDYOURSELF_DB!);
    const firstUnlock = afterNotification.prepare("SELECT service_unlocked_at FROM users WHERE id='test-user'").get() as { service_unlocked_at: string };
    expect(firstUnlock.service_unlocked_at).toBeTruthy();
    expect(afterNotification.prepare("SELECT COUNT(*) AS count FROM payment_notifications WHERE notify_id='event-zero'").get()).toEqual({ count: 1 });
    afterNotification.close();

    const pendingToken = 'd'.repeat(64);
    const pending = runWithUser({ id: 'test-user', username: 'test-user' }, () => createOrder('0.01', pendingToken));
    mock.result = { code: '10000', out_trade_no: pending.id, total_amount: '0.01', trade_status: 'TRADE_SUCCESS', trade_no: 'trade-query' };
    await reconcilePendingOrders();
    expect(runWithUser({ id: 'test-user', username: 'test-user' }, () => orderForToken(pendingToken)?.status)).toBe('paid');
    const afterQuery = new DatabaseSync(process.env.BUILDYOURSELF_DB!);
    expect(afterQuery.prepare("SELECT service_unlocked_at FROM users WHERE id='test-user'").get()).toEqual(firstUnlock);
    expect(afterQuery.prepare("SELECT service_unlocked FROM users WHERE id='other-user'").get()).toEqual({ service_unlocked: 0 });
    afterQuery.close();
  });
});
