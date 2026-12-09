import { randomBytes } from 'node:crypto';
import { AlipayGateway, loadPaymentConfig } from '@/lib/alipay-gateway';
import { createOrder, orderForToken, reconcileOrder } from '@/lib/payment-orders';
import { cookies } from 'next/headers';
import { validPaymentOrigin } from '@/lib/payment-origin';
import { authenticated } from '@/lib/api-auth';
import { serviceUnlocked } from '@/lib/pi-config';

export const runtime = 'nodejs';
export const POST = authenticated(async function POST(request: Request) {
  let stage = 'configuration';
  if (serviceUnlocked()) return Response.redirect(`${process.env.ALIPAY_BASE_URL}/`, 303);
  try {
    const baseUrl = process.env.ALIPAY_BASE_URL;
    if (!validPaymentOrigin(baseUrl, request.headers.get('origin'), process.env.ALIPAY_MODE, process.env.ALIPAY_ALLOW_LOCAL_HTTP === 'true')) return new Response('支付地址配置无效。', { status: 400 });
    if (!baseUrl) return new Response('支付地址配置无效。', { status: 400 });
    const jar = await cookies();
    const existing = jar.get('purchase_token')?.value;
    const existingOrder = existing ? orderForToken(existing) : undefined;
    let resumedOrder = existingOrder;
    if (existingOrder?.status === 'pending') {
      stage = 'reconcile';
      resumedOrder = await reconcileOrder(existingOrder);
    }
    if (resumedOrder && resumedOrder.status !== 'pending') return Response.redirect(`${baseUrl}/payments/return`, 303);
    stage = 'payment-config';
    const config = loadPaymentConfig();
    stage = 'gateway-init';
    const gateway = new AlipayGateway(config);
    if (process.env.ALIPAY_NOTIFY_URL) {
      const url = new URL(process.env.ALIPAY_NOTIFY_URL);
      if (!config.sellerId || !['http:', 'https:'].includes(url.protocol) || url.href !== process.env.ALIPAY_NOTIFY_URL || url.username || url.password) throw new Error('通知配置无效');
    }
    stage = 'request';
    const form = await request.formData();
    const submittedToken = String(form.get('token') ?? '').trim();
    stage = 'order';
    if (submittedToken && !/^[a-f0-9]{64}$/.test(submittedToken)) return new Response('支付请求无效。', { status: 400 });
    const token = submittedToken || randomBytes(32).toString('hex');
    const order = resumedOrder ?? createOrder(process.env.ALIPAY_PRICE ?? '0.01', token);
    if (!resumedOrder && 'token' in order) jar.set('purchase_token', order.token, { httpOnly: true, sameSite: 'lax', secure: baseUrl.startsWith('https:'), path: '/', maxAge: 60 * 60 * 24 * 30 });
    stage = 'form';
    const html = gateway.pagePay({ outTradeNo: order.id, totalAmount: order.amount, subject: 'BuildYourself 买断' }, `${baseUrl}/payments/return`, process.env.ALIPAY_NOTIFY_URL);
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch (error) {
    const known = error instanceof Error && ['ALIPAY_MODE must be sandbox or production', 'ALIPAY_SANDBOX_CONFIG must be an absolute path', 'Invalid sandbox configuration', 'ALIPAY_SELLER_ID is required'].includes(error.message) ? error.message : 'unknown';
    console.error(`发起支付失败：${stage} (${known}; 模式=${process.env.ALIPAY_MODE})`);
    return new Response(stage === 'reconcile' ? '暂时无法确认订单状态，请稍后重试；请勿重复付款。' : '暂时无法发起支付，请检查支付配置。', { status: 503 });
  }
});
