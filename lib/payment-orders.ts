import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './store';
import { AlipayGateway, amountInFen, loadPaymentConfig } from './alipay-gateway';
import { currentUserId } from './user-context';

export type PaymentOrder = { id: string; amount: string; status: 'pending' | 'paid' | 'closed'; trade_no: string | null; access_hash: string; paid_amount: string | null };

function withDb<T>(fn: (db: DatabaseSync) => T): T {
  const db = openDatabase();
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY, amount TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','paid','closed')),
      access_hash TEXT NOT NULL UNIQUE, trade_no TEXT UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, paid_amount TEXT
    ); CREATE TABLE IF NOT EXISTS payment_notifications (
      notify_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, trade_no TEXT NOT NULL, created_at TEXT NOT NULL
    );`);
    const columns = db.prepare('PRAGMA table_info(payment_orders)').all() as Array<{ name: string }>;
    if (!columns.some(column => column.name === 'paid_amount')) db.exec('ALTER TABLE payment_orders ADD COLUMN paid_amount TEXT');
    if (!columns.some(column => column.name === 'user_id')) db.exec("ALTER TABLE payment_orders ADD COLUMN user_id TEXT NOT NULL DEFAULT ''");
    return fn(db);
  } finally { db.close(); }
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function orderForToken(token: string): PaymentOrder | undefined {
  if (!/^[a-f0-9]{64}$/.test(token)) return undefined;
  return withDb(db => db.prepare('SELECT id,amount,status,trade_no,access_hash,paid_amount FROM payment_orders WHERE access_hash=? AND user_id=?').get(digest(token), currentUserId()) as PaymentOrder | undefined);
}

function findOrder(id: string): PaymentOrder | undefined {
  return withDb(db => db.prepare('SELECT id,amount,status,trade_no,access_hash,paid_amount FROM payment_orders WHERE id=?').get(id) as PaymentOrder | undefined);
}

export function createOrder(amount: string, token: string, userId = currentUserId()) {
  const fen = amountInFen(amount);
  if (fen === null || fen < 1n || fen > 10000000000n) throw new Error('请先配置有效的收款金额。');
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('支付请求无效');
  const existing = orderForToken(token);
  if (existing) {
    if (existing.status !== 'pending' || existing.amount !== amount) throw new Error('订单状态已改变');
    return { id: existing.id, token, amount: existing.amount };
  }
  const id = randomUUID().replaceAll('-', '');
  const now = new Date().toISOString();
  withDb(db => db.prepare('INSERT OR IGNORE INTO payment_orders (id,amount,status,access_hash,trade_no,created_at,updated_at,user_id) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)').run(id, amount, 'pending', digest(token), now, now, userId));
  const actual = orderForToken(token);
  if (!actual || actual.status !== 'pending' || actual.amount !== amount) throw new Error('订单状态已改变');
  return { id: actual.id, token, amount };
}

function applyPaid(order: PaymentOrder, tradeNo: string, notifyId?: string, paidAmount?: string) {
  if (!tradeNo) throw new Error('缺少支付宝交易号');
  if (paidAmount && (amountInFen(paidAmount) === null || amountInFen(paidAmount)! > amountInFen(order.amount)!)) throw new Error('实付金额无效');
  withDb(db => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const current = db.prepare('SELECT id,amount,status,trade_no,access_hash FROM payment_orders WHERE id=?').get(order.id) as PaymentOrder | undefined;
      if (!current || (current.trade_no && current.trade_no !== tradeNo) || current.status === 'closed') throw new Error('订单状态不匹配');
      if (notifyId) {
        const event = db.prepare('SELECT order_id,trade_no FROM payment_notifications WHERE notify_id=?').get(notifyId) as { order_id: string; trade_no: string } | undefined;
        if (event && (event.order_id !== order.id || event.trade_no !== tradeNo)) throw new Error('通知标识冲突');
        if (!event) db.prepare('INSERT INTO payment_notifications VALUES (?, ?, ?, ?)').run(notifyId, order.id, tradeNo, new Date().toISOString());
      }
      db.prepare("UPDATE payment_orders SET status='paid', trade_no=?, updated_at=?, paid_amount=COALESCE(paid_amount, ?) WHERE id=?").run(tradeNo, new Date().toISOString(), paidAmount || null, order.id);
      const updated = db.prepare('SELECT user_id FROM payment_orders WHERE id=?').get(order.id) as { user_id: string } | undefined;
      if (!updated?.user_id) throw new Error('支付订单缺少所属用户');
      db.prepare("UPDATE users SET service_unlocked=1,service_unlocked_at=COALESCE(service_unlocked_at,?) WHERE id=?").run(new Date().toISOString(), updated.user_id);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  });
}

export function receiveNotification(params: Record<string, string>): boolean {
  const gateway = new AlipayGateway(loadPaymentConfig());
  const order = findOrder(params.out_trade_no ?? '');
  if (!order || !gateway.matchesNotification(params, { outTradeNo: order.id, totalAmount: order.amount })) return false;
  if (gateway.checkNotification(params, { outTradeNo: order.id, totalAmount: order.amount })) applyPaid(order, params.trade_no, params.notify_id, params.buyer_pay_amount);
  return true;
}

export async function reconcileOrder(order: PaymentOrder): Promise<PaymentOrder> {
  if (order.status !== 'pending') return order;
  const config = loadPaymentConfig();
  const result = await new AlipayGateway(config).query(order.id);
  if (result.code !== '10000') {
    if (result.sub_code === 'ACQ.TRADE_NOT_EXIST') return order;
    throw new Error('支付宝订单查询未成功');
  }
  const amount = amountInFen(String(result.total_amount ?? ''));
  // Query is authenticated with this application's key; the response signature,
  // locally generated order ID and amount bind it to this merchant. The query
  // response does not guarantee seller_id; when supplied it must also match.
  if (result.out_trade_no !== order.id || amount === null || amount !== amountInFen(order.amount) || (config.sellerId && result.seller_id && result.seller_id !== config.sellerId)) throw new Error('支付宝查询结果与订单不符');
  if (!['WAIT_BUYER_PAY', 'TRADE_SUCCESS', 'TRADE_FINISHED', 'TRADE_CLOSED'].includes(String(result.trade_status))) throw new Error('支付宝订单状态未知');
  if ((result.trade_status === 'TRADE_SUCCESS' || result.trade_status === 'TRADE_FINISHED') && !result.trade_no) throw new Error('缺少支付宝交易号');
  if ((result.trade_status === 'TRADE_SUCCESS' || result.trade_status === 'TRADE_FINISHED') && result.trade_no) applyPaid(order, String(result.trade_no), undefined, result.buyer_pay_amount ? String(result.buyer_pay_amount) : undefined);
  if (result.trade_status === 'TRADE_CLOSED') withDb(db => db.prepare("UPDATE payment_orders SET status='closed', updated_at=? WHERE id=? AND status='pending'").run(new Date().toISOString(), order.id));
  return findOrder(order.id) ?? order;
}

export async function reconcilePendingOrders() {
    const orders = withDb(db => db.prepare("SELECT id,amount,status,trade_no,access_hash,paid_amount FROM payment_orders WHERE status='pending' ORDER BY updated_at LIMIT 50").all() as PaymentOrder[]);
  for (const order of orders) {
    try { await reconcileOrder(order); } catch { /* Keep the order pending for the next retry. */ }
    withDb(db => db.prepare('UPDATE payment_orders SET updated_at=? WHERE id=? AND status=?').run(new Date().toISOString(), order.id, 'pending'));
  }
}

/** For trusted merchant-side use only; do not expose without authentication. */
export async function refundOrder(orderId: string, amount: string, requestId: string) {
  const fen = amountInFen(amount);
  if (fen === null || fen < 1n || !/^[A-Za-z0-9_-]{1,64}$/.test(requestId)) throw new Error('退款参数无效');
  const order = findOrder(orderId);
  if (!order || order.status !== 'paid') throw new Error('订单未确认支付');
  const paidFen = order.paid_amount ? amountInFen(order.paid_amount) : null;
  if (paidFen === null) throw new Error('缺少已验证的实付金额，暂不能退款');
  withDb(db => {
    db.exec(`CREATE TABLE IF NOT EXISTS payment_refunds (request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','succeeded')), created_at TEXT NOT NULL)`);
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db.prepare('SELECT order_id,amount FROM payment_refunds WHERE request_id=?').get(requestId) as { order_id: string; amount: string } | undefined;
      if (existing && (existing.order_id !== orderId || existing.amount !== amount)) throw new Error('退款请求号已被其他请求使用');
      if (!existing) {
        const rows = db.prepare('SELECT amount FROM payment_refunds WHERE order_id=?').all(orderId) as Array<{ amount: string }>;
        const total = rows.reduce((sum, row) => sum + (amountInFen(row.amount) ?? 0n), 0n);
        if (total + fen > paidFen) throw new Error('退款金额超过实付金额');
        db.prepare("INSERT INTO payment_refunds VALUES (?, ?, ?, 'pending', ?)").run(requestId, orderId, amount, new Date().toISOString());
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  });
  const result = await new AlipayGateway(loadPaymentConfig()).refund(orderId, amount, requestId);
  if (result.code === '10000' && result.fund_change === 'Y') {
    withDb(db => db.prepare("UPDATE payment_refunds SET status='succeeded' WHERE request_id=?").run(requestId));
  }
  return result;
}

/** Query an uncertain refund using its original request ID. */
export async function queryOrderRefund(orderId: string, requestId: string) {
  const refund = withDb(db => {
    db.exec(`CREATE TABLE IF NOT EXISTS payment_refunds (request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','succeeded')), created_at TEXT NOT NULL)`);
    return db.prepare('SELECT order_id,created_at FROM payment_refunds WHERE request_id=?').get(requestId) as { order_id: string; created_at: string } | undefined;
  });
  if (!refund || refund.order_id !== orderId) throw new Error('退款请求不存在');
  if (Date.now() - Date.parse(refund.created_at) < 10_000) throw new Error('请稍后查询退款结果');
  const result = await new AlipayGateway(loadPaymentConfig()).queryRefund(orderId, requestId);
  if (result.code === '10000' && result.refund_status === 'REFUND_SUCCESS') withDb(db => db.prepare("UPDATE payment_refunds SET status='succeeded' WHERE request_id=?").run(requestId));
  return result;
}

/** Close only after checking that the local order is still unpaid. */
export async function closeOrder(orderId: string) {
  const order = findOrder(orderId);
  if (!order || order.status !== 'pending') throw new Error('订单不是待支付状态');
  const checked = await reconcileOrder(order);
  if (checked.status !== 'pending') throw new Error('订单状态已改变');
  const result = await new AlipayGateway(loadPaymentConfig()).close(orderId);
  if (result.code === '10000' && result.out_trade_no === orderId) withDb(db => db.prepare("UPDATE payment_orders SET status='closed', updated_at=? WHERE id=? AND status='pending'").run(new Date().toISOString(), orderId));
  return result;
}
