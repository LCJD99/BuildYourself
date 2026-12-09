import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default function ProductPage() {
  const price = process.env.ALIPAY_PRICE;

  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-slate-800">
      <p className="text-sm font-medium text-violet-700">BuildYourself</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight">让目标落到每一天</h1>
      <p className="mt-5 text-lg leading-8 text-slate-600">
        BuildYourself 是一个目标与行动管理工具，帮助你澄清长期目标，规划每周行动，并记录反馈与复盘。
      </p>
      <section className="mt-10 grid gap-4 sm:grid-cols-3" aria-label="产品功能">
        {[
          ['澄清目标', '整理目标、成功标准与里程碑。'],
          ['规划行动', '调整每周计划，安排近期行动。'],
          ['记录与复盘', '记录行动反馈，回顾进展并规划下一周。'],
        ].map(([title, description]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          </div>
        ))}
      </section>
      <section className="mt-10 rounded-xl border border-violet-200 bg-violet-50 p-6">
        <h2 className="text-xl font-semibold">一次付款</h2>
        <p className="mt-2 text-sm text-slate-600">使用支付宝付款，不自动续费。</p>
        <p className="mt-4 text-2xl font-semibold">{price ? `¥${price}` : '价格尚未配置'}</p>
        <Link href="/payments" className="mt-5 inline-block rounded-lg bg-violet-700 px-5 py-3 font-medium text-white hover:bg-violet-800">
          前往支付宝付款
        </Link>
      </section>
    </main>
  );
}
