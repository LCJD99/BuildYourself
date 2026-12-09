'use client';

import { useState } from 'react';

export function LoginPanel({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const [registering, setRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit() {
    setPending(true); setError('');
    try {
      const response = await fetch(`/api/auth/${registering ? 'register' : 'login'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '登录失败');
      await onAuthenticated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '登录失败'); }
    finally { setPending(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-background px-4"><form className="w-full max-w-sm space-y-5 rounded-2xl border bg-ctp-mantle p-8" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div><h1 className="text-2xl font-semibold">BuildYourself</h1><p className="mt-2 text-sm text-ctp-subtext1">长期目标与行动管理</p></div>
    <h2 className="text-lg font-medium">{registering ? '注册新账号' : '登录'}</h2>
    <label className="block space-y-1 text-sm">用户名<input className="w-full rounded-lg border p-2" value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required /></label>
    <label className="block space-y-1 text-sm">密码<input className="w-full rounded-lg border p-2" type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={registering ? 'new-password' : 'current-password'} required minLength={registering ? 8 : undefined} /></label>
    {error && <p role="alert" className="text-sm text-ctp-red">{error}</p>}
    <button className="w-full rounded-lg bg-ctp-mauve p-2 text-white disabled:opacity-50" disabled={pending}>{pending ? '请稍候…' : registering ? '注册并登录' : '登录'}</button>
    <button type="button" className="w-full text-sm text-ctp-mauve" onClick={() => { setRegistering(!registering); setError(''); }}>{registering ? '已有账号，返回登录' : '注册新账号'}</button>
  </form></main>;
}
