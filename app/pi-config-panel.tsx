'use client';

import { useState } from 'react';
import type { publicPiConfig } from '@/lib/pi-config';

export type PublicPiConfig = ReturnType<typeof publicPiConfig>;

export function PiConfigPanel({ initial, onSaved }: { initial: PublicPiConfig; onSaved: () => Promise<void> | void }) {
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [model, setModel] = useState(initial.model);
  const [apiKey, setApiKey] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    setPending(true); setMessage('');
    try {
      const response = await fetch('/api/pi-config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, model, apiKey }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '保存失败');
      setApiKey('');
      setMessage('模型验证通过，配置已保存。');
      await onSaved();
    } catch (error) { setMessage(error instanceof Error ? error.message : '保存失败'); }
    finally { setPending(false); }
  }
  return <div className="space-y-5">
    <div><h1 className="text-2xl font-semibold">模型配置</h1><p className="mt-2 text-sm text-ctp-subtext1">填写你自己的 OpenAI 兼容服务。保存前服务器会调用 pi 验证模型与密钥，验证通过后才会生效。</p></div>
    <label className="block space-y-1 text-sm">Base URL<input className="w-full rounded-lg border p-2" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.openai.com/v1" /></label>
    <label className="block space-y-1 text-sm">Model<input className="w-full rounded-lg border p-2" value={model} onChange={event => setModel(event.target.value)} placeholder="gpt-4o-mini" /></label>
    <label className="block space-y-1 text-sm">API Key<input className="w-full rounded-lg border p-2" type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={initial.configured ? `已保存：${initial.apiKeyPreview}，留空则沿用原密钥` : 'sk-...'} autoComplete="new-password" /></label>
    {message && <p role="status" className="text-sm">{message}</p>}
    <button className="rounded-lg bg-ctp-mauve px-4 py-2 text-white disabled:opacity-50" disabled={pending} onClick={() => void save()}>{pending ? '正在验证模型…' : '保存并验证'}</button>
  </div>;
}
