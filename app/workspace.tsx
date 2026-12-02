'use client';

import { useEffect, useState } from 'react';
import { createHttpV2Gateway, MemoryV2Adapter } from './v2/gateway';
import { resolveUserTimeZone, todayInTimeZone, weekStartForDate } from './v2/domain/calendar';
import { WorkspaceSession, type SessionIndexStorage, type SessionUrlSync, type WorkspaceSnapshot } from './v2/session/workspace-session';
import { WorkspaceShell } from './v2/views/WorkspaceShell';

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
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);

  useEffect(() => {
    const memoryMode = process.env.NEXT_PUBLIC_WORKSPACE_MODE === 'memory';
    const timeZone = resolveUserTimeZone();
    const today = todayInTimeZone(timeZone);
    const gateway = memoryMode
      ? new MemoryV2Adapter({ today, currentWeekStart: weekStartForDate(today), timeZone })
      : createHttpV2Gateway();
    const created = new WorkspaceSession(gateway, {
      storage: memoryMode ? null : browserStorage(),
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
  }, []);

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

  return <WorkspaceShell session={session} snapshot={snapshot} memoryMode={process.env.NEXT_PUBLIC_WORKSPACE_MODE === 'memory'} />;
}
