'use client';

import { useEffect, useState } from 'react';
import { createHttpV2Gateway } from './v2/gateway';
import { resolveUserTimeZone, todayInTimeZone } from './v2/domain/calendar';
import { WorkspaceSession, type SessionIndexStorage, type SessionUrlSync, type WorkspaceSnapshot } from './v2/session/workspace-session';
import { WorkspaceShell } from './v2/views/WorkspaceShell';
import { LoginPanel } from './login-panel';
import { PiConfigPanel } from './pi-config-panel';
import type { AuthState } from './auth-state';

function browserStorage(): SessionIndexStorage | null {
  if (typeof window === 'undefined') return null;
  return {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  };
}

function browserUrlSync(): SessionUrlSync | null {
  if (typeof window === 'undefined') return null;
  return {
    readSearch: () => window.location.search,
    writeSearch: search => {
      const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    },
  };
}

export default function Workspace() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [sessionKey, setSessionKey] = useState(0);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAuth(null);
    setSession(null);
    setSnapshot(null);
    window.location.assign('/');
  }

  async function refreshAuth() {
    const response = await fetch('/api/auth/me', { cache: 'no-store' });
    if (response.status === 401) { setAuth(null); return; }
    if (!response.ok) throw new Error('无法读取登录状态');
    setAuth(await response.json() as AuthState);
  }

  useEffect(() => { void refreshAuth().catch(() => setAuth(null)).finally(() => setAuthLoading(false)); }, []);

  useEffect(() => {
    if (!auth?.hasService || !auth.hasPiConfig) { setSession(null); setSnapshot(null); return; }
    const timeZone = resolveUserTimeZone();
    const today = todayInTimeZone(timeZone);
    const gateway = createHttpV2Gateway();
    const created = new WorkspaceSession(gateway, {
      storage: browserStorage(),
      urlSync: browserUrlSync(),
    });
    setSession(created);
    setSnapshot(created.getSnapshot());

    const unsubscribe = created.subscribe(() => {
      setSnapshot(created.getSnapshot());
    });

    void created.bootstrap(window.location.search);

    const handlePopState = () => {
      void created.bootstrap(window.location.search);
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      unsubscribe();
      created.dispose();
    };
  }, [auth?.user.id, auth?.hasService, auth?.hasPiConfig, sessionKey]);

  if (authLoading) return <main className="grid min-h-screen place-items-center text-sm text-ctp-subtext1">正在检查登录状态…</main>;
  if (!auth) return <LoginPanel onAuthenticated={refreshAuth} />;
  if (!auth.hasService) return <main className="mx-auto max-w-xl space-y-5 px-6 py-20"><div className="flex items-start justify-between gap-4"><h1 className="text-2xl font-semibold">获取完整服务</h1><button className="text-sm text-ctp-mauve" onClick={() => void logout()}>退出登录</button></div><p className="text-sm text-ctp-subtext1">当前账号：{auth.user.username}。一次支付 {process.env.NEXT_PUBLIC_ALIPAY_PRICE ?? '0.01'} 元即可长期使用个人工作空间，不自动续费；付款后按引导配置自己的模型。</p><form method="post" action="/api/payments/checkout"><button className="rounded-lg bg-ctp-mauve px-5 py-2 text-white">支付宝支付 {process.env.NEXT_PUBLIC_ALIPAY_PRICE ?? '0.01'} 元</button></form><a className="inline-block text-sm text-ctp-mauve" href="/payments">查看订单详情</a></main>;
  if (!auth.hasPiConfig) return <main className="mx-auto max-w-xl space-y-5 px-6 py-16"><div className="flex items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">配置你的模型</h1><p className="mt-2 text-sm text-ctp-subtext1">当前账号：{auth.user.username}</p></div><button className="text-sm text-ctp-mauve" onClick={() => void logout()}>退出登录</button></div><PiConfigPanel initial={auth.piConfig} onSaved={async () => { await refreshAuth(); setSessionKey(key => key + 1); }} /></main>;

  if (!session || !snapshot) {
    return (
      <main className="min-h-screen bg-background lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="hidden border-r border-ctp-surface0 bg-ctp-mantle p-6 lg:block"><strong>BuildYourself</strong><p className="mt-1 text-xs text-ctp-subtext1">长期目标与行动管理</p></aside>
        <section>
          <header className="flex h-16 items-center border-b px-8 text-sm text-ctp-subtext1">工作空间 / 加载中</header>
          <div className="mx-auto max-w-6xl p-8">
            <p className="text-sm text-ctp-subtext1">正在初始化工作空间…</p>
          </div>
        </section>
      </main>
    );
  }

  return <WorkspaceShell session={session} snapshot={snapshot} user={auth.user} />;
}
