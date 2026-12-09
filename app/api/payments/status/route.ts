import { cookies } from 'next/headers';
import { orderForToken, reconcileOrder } from '@/lib/payment-orders';
import { authenticated } from '@/lib/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = authenticated(async function GET(_request: Request) {
  const token = (await cookies()).get('purchase_token')?.value;
  if (!token) return Response.json({ status: 'unknown' });
  const order = orderForToken(token);
  if (!order) return Response.json({ status: 'unknown' });
  try { const current = await reconcileOrder(order); return Response.json({ status: current.status, amount: current.amount, tradeNo: current.status === 'paid' ? current.trade_no : null }); }
  catch { return Response.json({ status: order.status, amount: order.amount, tradeNo: order.status === 'paid' ? order.trade_no : null }); }
});
