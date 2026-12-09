import { receiveNotification } from '@/lib/payment-orders';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return new Response('fail');
    const entries = new URLSearchParams(await request.text());
    const params: Record<string, string> = {};
    for (const [key, value] of entries) {
      if (key in params) return new Response('fail');
      params[key] = value;
    }
    return new Response(receiveNotification(params) ? 'success' : 'fail');
  } catch { return new Response('fail'); }
}
