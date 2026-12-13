'use client';
import { useEffect, useState } from 'react';
import { NODE_SPECS } from '@/shared/nodeSpecs';
import { NODE_TYPES, type Graph, type NodeType } from '@/shared/types';
import { api, API } from '@/lib/api';
import { useWF } from '@/store/useWorkflowStore';

export interface Wf { id: string; name: string; version: number; triggerType: 'manual' | 'webhook' | 'cron'; cron: string | null; active: boolean; webhookToken: string }
interface Tpl { id: string; name: string; description: string; graph: Graph }

export default function Sidebar({ wf, say, onMeta, onTemplate, onRollback, onReplay, onRerun }: {
  wf: Wf | null; say: (m: string) => void; onMeta: (p: Partial<Wf>) => void; onTemplate: (t: Tpl) => void;
  onRollback: (v: number) => void; onReplay: (id: string) => void; onRerun: (id: string) => void;
}) {
  const [tab, setTab] = useState<'build' | 'history' | 'settings'>('build');
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [versions, setVersions] = useState<any[]>([]);
  const [secrets, setSecrets] = useState<string[]>([]);
  const [sname, setSname] = useState('');
  const [svalue, setSvalue] = useState('');
  const [cron, setCron] = useState('');
  const addNode = useWF((s) => s.addNode);
  const runStatus = useWF((s) => s.runStatus);

  useEffect(() => { api('/api/templates').then(setTpls).catch(() => {}); api('/api/secrets').then(setSecrets).catch(() => {}); }, []);
  useEffect(() => { setCron(wf?.cron ?? ''); }, [wf?.id, wf?.cron]);
  useEffect(() => { if (wf && tab === 'history') api(`/api/workflows/${wf.id}/runs`).then(setRuns).catch(() => {}); }, [wf?.id, tab, runStatus]);
  useEffect(() => { if (wf && tab === 'history') api(`/api/workflows/${wf.id}/versions`).then(setVersions).catch(() => {}); }, [wf?.id, wf?.version, tab]);

  async function upload(file?: File) {
    if (!file) return;
    try { const r = await api('/api/docs', { method: 'POST', body: { source: file.name, text: await file.text() } }); say(`Added ${r.chunks} passages from ${file.name}`); } catch (e) { say((e as Error).message); }
  }
  async function saveSecret() {
    try { await api('/api/secrets', { method: 'PUT', body: { name: sname, value: svalue } }); setSecrets(await api('/api/secrets')); setSname(''); setSvalue(''); say('Secret saved'); } catch (e) { say((e as Error).message); }
  }

  return (
    <nav className="side" aria-label="Workflow tools">
      <div className="tabs" role="tablist">
        {(['build', 'history', 'settings'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'build' ? 'Build' : t === 'history' ? 'History' : 'Settings'}</button>)}
      </div>

      {tab === 'build' && <>
        <h3>Add a node</h3>
        <div className="palette-grid">
          {NODE_TYPES.filter((t) => t !== 'trigger').map((t: NodeType) => <button key={t} title={NODE_SPECS[t].desc} onClick={() => addNode(t)}>{NODE_SPECS[t].label}</button>)}
        </div>
        <h3>Start from a template</h3>
        {tpls.map((t) => <button key={t.id} className="tpl" onClick={() => onTemplate(t)}><strong>{t.name}</strong><span>{t.description}</span></button>)}
      </>}

      {tab === 'history' && <>
        <h3>Recent runs</h3>
        {runs.length === 0 && <p className="muted small">No runs yet.</p>}
        {runs.map((r) => (
          <div key={r.id} className="item">
            <button className="link" onClick={() => onReplay(r.id)} title="Replay on the canvas"><span className={`dot ${r.status}`} />{new Date(r.startedAt).toLocaleTimeString()} <span className="muted">v{r.version}</span></button>
            <button className="link small" onClick={() => onRerun(r.id)} title="Run again with the same input">Re-run</button>
          </div>
        ))}
        <h3>Versions</h3>
        {versions.map((v) => (
          <div key={v.version} className="item"><span>v{v.version} <span className="muted small">{new Date(v.createdAt).toLocaleString()}</span></span>
            {v.version !== wf?.version && <button className="link small" onClick={() => onRollback(v.version)}>Restore</button>}</div>
        ))}
      </>}

      {tab === 'settings' && wf && <>
        <h3>How this workflow starts</h3>
        <label>Trigger
          <select value={wf.triggerType} onChange={(e) => onMeta({ triggerType: e.target.value as Wf['triggerType'] })}>
            <option value="manual">Manual (Run button)</option><option value="webhook">Webhook</option><option value="cron">Schedule</option>
          </select></label>
        {wf.triggerType === 'cron' && <label>Cron schedule<input value={cron} placeholder="*/15 * * * *" onChange={(e) => setCron(e.target.value)} onBlur={() => onMeta({ cron })} /></label>}
        {wf.triggerType !== 'manual' && <label className="check"><input type="checkbox" checked={wf.active} onChange={(e) => onMeta({ active: e.target.checked })} />Active</label>}
        {wf.triggerType === 'webhook' && <p className="muted small">POST JSON to <code>{API}/hooks/{wf.webhookToken}</code>. Add an <code>Idempotency-Key</code> header to ignore duplicates.</p>}
        <h3>Knowledge for search nodes</h3>
        <input type="file" accept=".txt,.md,.csv,.json" onChange={(e) => upload(e.target.files?.[0])} />
        <h3>Secrets</h3>
        <p className="muted small">Use them as <code>{'{{secrets.NAME}}'}</code>. Stored encrypted. {secrets.length ? `Saved: ${secrets.join(', ')}` : ''}</p>
        <input placeholder="NAME" value={sname} onChange={(e) => setSname(e.target.value.toUpperCase())} />
        <input placeholder="value" type="password" value={svalue} onChange={(e) => setSvalue(e.target.value)} />
        <button onClick={saveSecret} disabled={!sname || !svalue}>Save secret</button>
      </>}
    </nav>
  );
}
