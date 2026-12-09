import { randomBytes } from 'node:crypto';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, CircleHelp, Clock3, LockKeyhole, Sparkles } from 'lucide-react';
import { AuthError, requirePageUser } from '@/lib/auth';
import { serviceUnlocked } from '@/lib/pi-config';

export const dynamic = 'force-dynamic';

export default async function PaymentPage() {
  let userId: string;
  try { userId = (await requirePageUser()).id; }
  catch (error) { if (error instanceof AuthError) redirect('/'); throw error; }
  if (serviceUnlocked(userId)) redirect('/');
  const price = process.env.ALIPAY_PRICE ?? '0.01';
  const token = randomBytes(32).toString('hex');

  return (
    <main className="min-h-screen bg-[#f5f5f8] px-4 pb-12 pt-6 text-[#363750] sm:px-8 sm:pt-9">
      <div className="mx-auto max-w-[1040px]">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-[#34354d]">
            <span className="grid size-9 place-items-center rounded-xl bg-[#7d45da] text-white shadow-[0_4px_12px_rgba(125,69,218,0.18)]"><Sparkles size={18} /></span>
            BuildYourself
          </Link>
          <Link href="/product" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#777990] transition-colors hover:text-[#7d45da] sm:text-sm">
            <ArrowLeft size={15} /> 返回商品介绍
          </Link>
        </header>

        <div className="mx-auto mt-14 max-w-[860px] sm:mt-20">
          <div className="mb-8 flex items-center gap-3 text-xs font-medium text-[#9697aa]">
            <span className="grid size-6 place-items-center rounded-full bg-[#ede5fb] text-[#7d45da]">1</span>
            <span className="text-[#6640aa]">确认订单</span>
            <span className="h-px w-8 bg-[#dedee9] sm:w-14" />
            <span className="grid size-6 place-items-center rounded-full bg-[#eaeaf0]">2</span>
            <span>支付宝付款</span>
          </div>

          <div className="mb-7">
            <p className="mb-2 text-xs font-semibold tracking-[0.14em] text-[#9873d4]">CHECKOUT</p>
            <h1 className="!text-[28px] !font-bold !tracking-tight text-[#32334b] sm:!text-[34px]">确认你的订单</h1>
            <p className="mt-2 text-sm leading-7 text-[#8b8da1]">再向前一步，让每一个目标都有迹可循。</p>
          </div>

          <div className="grid overflow-hidden rounded-[22px] border border-[#e7e6ef] bg-white shadow-[0_16px_50px_rgba(62,49,96,0.07)] md:grid-cols-[1.08fr_0.92fr]">
            <section className="p-6 sm:p-9 md:border-r md:border-[#f0eff5]" aria-labelledby="order-title">
              <p className="text-xs font-semibold tracking-[0.12em] text-[#a3a1b1]">订单详情</p>
              <div className="mt-6 flex items-start gap-4">
                <div className="grid size-[58px] shrink-0 place-items-center rounded-[18px] bg-[#f0eafa] text-[#8b5bd8]"><Sparkles size={25} strokeWidth={1.7} /></div>
                <div className="min-w-0 pt-0.5">
                  <h2 id="order-title" className="!text-[17px] !font-semibold text-[#393950]">BuildYourself</h2>
                  <p className="mt-1.5 text-sm text-[#9a9bad]">目标与行动管理工具</p>
                </div>
              </div>
              <div className="mt-8 space-y-4 rounded-2xl bg-[#f8f7fb] px-5 py-5">
                <p className="flex items-center gap-2.5 text-sm text-[#66677e]"><Check size={16} className="shrink-0 text-[#a178df]" /> 澄清目标与规划行动</p>
                <p className="flex items-center gap-2.5 text-sm text-[#66677e]"><Check size={16} className="shrink-0 text-[#a178df]" /> 记录反馈，回顾每一步</p>
                <p className="flex items-center gap-2.5 text-sm text-[#66677e]"><Check size={16} className="shrink-0 text-[#a178df]" /> 一次付款，不自动续费</p>
              </div>
              <p className="mt-6 flex items-center gap-2 text-xs leading-6 text-[#a0a0b0]"><Clock3 size={14} className="shrink-0" /> 保留本浏览器数据以便查询订单状态</p>
            </section>

            <section className="border-t border-[#f0eff5] bg-[#fdfcff] p-6 sm:p-9 md:border-t-0" aria-labelledby="payment-title">
              <p className="text-xs font-semibold tracking-[0.12em] text-[#a3a1b1]">支付金额</p>
              {price ? <p className="mt-4 flex items-baseline gap-1 text-[#33344b]"><span className="text-xl font-semibold">¥</span><span className="font-mono text-[42px] font-medium tracking-tight">{price}</span><span className="ml-2 text-xs text-[#aaaaba]">CNY</span></p> : <p className="mt-5 text-base font-semibold text-[#9a6dbf]">收款价格尚未配置</p>}
              <div className="my-7 h-px bg-[#eeedf3]" />
              <h2 id="payment-title" className="!text-sm !font-semibold text-[#55566c]">支付方式</h2>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-[#c4aae9] bg-[#faf7ff] px-4 py-3.5">
                <div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-[#1677ff] text-sm font-bold text-white">支</span><span className="text-sm font-medium text-[#47485f]">支付宝</span></div>
                <span className="grid size-4 place-items-center rounded-full bg-[#8d5bd9] text-white"><Check size={11} strokeWidth={3} /></span>
              </div>
              <form method="post" action="/api/payments/checkout" className="mt-7">
                <input type="hidden" name="token" value={token} />
                <button type="submit" disabled={!price} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#8150d4] px-5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(129,80,212,0.23)] transition-colors hover:bg-[#7142c5] disabled:bg-[#ccc7d7] disabled:shadow-none">
                  使用支付宝付款 <ArrowRight size={16} />
                </button>
              </form>
              <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-[#a5a5b5]"><LockKeyhole size={13} /> 将跳转至支付宝完成支付</p>
            </section>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-[#a0a0b0]">
            <p>感谢你选择 BuildYourself</p>
            <Link href="/payments/return" className="inline-flex items-center gap-1.5 font-medium text-[#8d7aa9] transition-colors hover:text-[#7d45da]"><CircleHelp size={14} /> 查看本浏览器的订单状态 <ArrowRight size={13} /></Link>
          </div>
        </div>
      </div>
    </main>
  );
}
