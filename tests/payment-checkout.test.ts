vi.mock('../lib/auth', async importOriginal => ({ ...await importOriginal<typeof import('../lib/auth')>(), requireApiUser: async () => ({ id: 'test-user', username: 'test-user' }) }));
vi.mock('../lib/pi-config', () => ({ serviceUnlocked: () => false }));
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ order: { id: 'existing-order', amount: '0.01', status: 'pending' } as { id: string; amount: string; status: string } | undefined, cookie: 'a'.repeat(64), pagePay: vi.fn(() => '<form>pay</form>'), reconcile: vi.fn(), createOrder: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: state.cookie }), set: vi.fn() }) }));
vi.mock('@/lib/payment-origin', () => ({ validPaymentOrigin: () => true }));
vi.mock('@/lib/payment-orders', () => ({ orderForToken: () => state.order, createOrder: state.createOrder, reconcileOrder: state.reconcile }));
vi.mock('@/lib/alipay-gateway', () => ({ loadPaymentConfig: () => ({}), AlipayGateway: class { pagePay = state.pagePay; } }));
import { POST } from '../app/api/payments/checkout/route';

describe('payment checkout with an existing order', () => {
  beforeEach(() => {
    process.env.ALIPAY_BASE_URL = 'http://127.0.0.1:3018';
    process.env.ALIPAY_MODE = 'sandbox';
    state.order = { id: 'existing-order', amount: '0.01', status: 'pending' };
    state.reconcile.mockReset().mockImplementation(async () => state.order);
    state.pagePay.mockClear();
    state.createOrder.mockReset().mockImplementation((_amount, token) => ({ id: 'new-order', amount: '0.01', token }));
  });
  it('reopens the checkout for the existing unpaid order', async () => {
    const request = new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST', headers: { origin: 'http://127.0.0.1:3018' }, body: new URLSearchParams({ token: 'b'.repeat(64) }) });
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(state.pagePay).toHaveBeenCalledWith(expect.objectContaining({ outTradeNo: 'existing-order', totalAmount: '0.01' }), expect.any(String), undefined);
  });
  it('does not reopen an order already confirmed paid', async () => {
    state.reconcile.mockResolvedValue({ ...state.order, status: 'paid' });
    const response = await POST(new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST' }));
    expect(response.status).toBe(303);
    expect(state.pagePay).not.toHaveBeenCalled();
  });
  it('does not reopen an order when payment status cannot be checked', async () => {
    state.reconcile.mockRejectedValue(new Error('query failed'));
    const response = await POST(new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST' }));
    expect(response.status).toBe(503);
    expect(state.pagePay).not.toHaveBeenCalled();
  });

  it('generates a valid token for a homepage form submission without one', async () => {
    state.order = undefined;
    const response = await POST(new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST', headers: { origin: 'http://127.0.0.1:3018', 'content-type': 'application/x-www-form-urlencoded' } }));
    expect(response.status).toBe(200);
    expect(state.createOrder).toHaveBeenCalledWith('0.01', expect.stringMatching(/^[a-f0-9]{64}$/));
    expect(state.pagePay).toHaveBeenCalledWith(expect.objectContaining({ outTradeNo: 'new-order', totalAmount: '0.01' }), expect.any(String), undefined);
  });

  it('keeps a valid submitted token and rejects an invalid nonempty token', async () => {
    state.order = undefined;
    const validToken = 'b'.repeat(64);
    const valid = await POST(new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST', headers: { origin: 'http://127.0.0.1:3018', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: validToken }) }));
    expect(valid.status).toBe(200);
    expect(state.createOrder).toHaveBeenLastCalledWith('0.01', validToken);
    state.createOrder.mockClear();
    const invalid = await POST(new Request('http://127.0.0.1:3018/api/payments/checkout', { method: 'POST', headers: { origin: 'http://127.0.0.1:3018', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: 'invalid-token' }) }));
    expect(invalid.status).toBe(400);
    expect(state.createOrder).not.toHaveBeenCalled();
  });
});
