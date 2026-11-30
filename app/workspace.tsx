'use client';

import { useEffect, useState } from 'react';
import { createHttpV2Gateway } from './v2/gateway';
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
  }, []);

  if (!session || !snapshot) {
    return (
      <main className="demo-shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">枝</span>
            <span>
              <strong>BuildYourself</strong>
              <small>长期目标与行动管理</small>
            </span>
          </div>
        </aside>
        <section className="main-column">
          <header className="topbar">
            <div className="topbar-left">
              <span>工作空间 / <b>加载中</b></span>
            </div>
          </header>
          <div className="content">
            <p className="v2-booting">正在初始化工作空间…</p>
          </div>
        </section>
      </main>
    );
  }

  return <WorkspaceShell session={session} snapshot={snapshot} />;
}
