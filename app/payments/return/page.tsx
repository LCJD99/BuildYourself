'use client';
import { useEffect, useState } from 'react';

export default function PaymentReturnPage() {
  const [message, setMessage] = useState('正在确认订单状态…');
  const [tradeNo, setTradeNo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch('/api/payments/status', { cache: 'no-store' });
        const data = await response.json() as { status: string; tradeNo?: string | null };
        if (active) setPending(data.status === 'pending');
        if (active) setTradeNo(data.status === 'paid' ? data.tradeNo ?? null : null);
        if (active) setMessage(data.status === 'paid' ? '支付已确认。' : data.status === 'closed' ? '订单已关闭。' : data.status === 'pending' ? '订单尚未确认支付，请稍后刷新；请勿重复付款。' : '当前浏览器没有可查询的订单。');
      } catch { if (active) setMessage('暂时无法查询，请稍后刷新。'); }
    }
    void refresh();
    return () => { active = false; };
  }, []);
  return <main style={{ maxWidth: 560, margin: '4rem auto', padding: '1.5rem', lineHeight: 1.8 }}><h1>支付结果</h1><p>{message}</p>{tradeNo && <p>支付宝交易号：{tradeNo}</p>}{pending && <form method="post" action="/api/payments/checkout"><button type="submit">继续支付此订单</button></form>}<a href="/">返回 BuildYourself 继续使用</a></main>;
}
