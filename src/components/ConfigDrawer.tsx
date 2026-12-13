'use client';
import { useState } from 'react';
import { COMMON_FIELDS, NODE_SPECS, type Field } from '@/shared/nodeSpecs';
import type { NodeType } from '@/shared/types';
import { useWF } from '@/store/useWorkflowStore';
import { api } from '@/lib/api';

const show = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

function Input({ nodeId, f, value }: { nodeId: string; f: Field; value: unknown }) {
  const patch = useWF((s) => s.patchNode);
  const [local, setLocal] = useState(show(value));
  const commit = (raw: string) => {
    if (f.kind === 'json') { try { patch(nodeId, { [f.key]: raw.trim() ? JSON.parse(raw) : undefined }); return; } catch { /* keep text */ } }
    patch(nodeId, { [f.key]: raw });
  };
  if (f.kind === 'bool') return <label className="check"><input type="checkbox" checked={value === true || value === 'true'} onChange={(e) => patch(nodeId, { [f.key]: e.target.checked })} />{f.label}</label>;
  if (f.kind === 'number') return <label>{f.label}<input type="number" value={show(value)} placeholder={f.hint} onChange={(e) => patch(nodeId, { [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>;
  const multi = f.kind === 'area' || f.kind === 'json';
  const props = {
    value: f.kind === 'json' ? local : show(value), placeholder: f.hint,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => (f.kind === 'json' ? setLocal(e.target.value) : patch(nodeId, { [f.key]: e.target.value })),
    onBlur: f.kind === 'json' ? (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => commit(e.target.value) : undefined,
  };
  return <label>{f.label}{multi ? <textarea rows={f.kind === 'area' ? 5 : 3} {...props} /> : <input {...props} />}</label>;
}

export default function ConfigDrawer() {
  const { selected, nodes, edges, removeNode, patchNode } = useWF();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const node = nodes.find((n) => n.id === selected);
  if (!node) return null;
  const data = node.data as Record<string, any>;
  const kind = data.kind as NodeType;
  const spec = NODE_SPECS[kind];

  async function suggest() {
    setBusy(true); setNote('');
    try {
      const { kind: _k, ...rest } = data;
      const upstream = nodes.filter((n) => n.id !== node!.id).map((n) => ({ id: n.id, type: (n.data as any).kind as string }));
      const r = await api('/api/ai/suggest-config', { method: 'POST', body: { node: { type: kind, data: rest }, upstream } });
      patchNode(node!.id, r.patch);
      setNote(r.explanation || 'Applied suggested settings.');
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <aside className="drawer" key={node.id}>
      <h2>{spec.label} <span className="node-id">{node.id}</span></h2>
      <p className="muted">{spec.desc}</p>
      {spec.fields.map((f) => <Input key={f.key} nodeId={node.id} f={f} value={data[f.key]} />)}
      {kind !== 'trigger' && (
        <details>
          <summary>Reliability</summary>
          {COMMON_FIELDS.map((f) => <Input key={f.key} nodeId={node.id} f={f} value={data[f.key]} />)}
        </details>
      )}
      <p className="muted small">Reference earlier results with <code>{'{{nodes.ID.field}}'}</code>. Inputs from: {edges.filter((e) => e.target === node.id).map((e) => e.source).join(', ') || 'none yet'}.</p>
      {kind !== 'trigger' && <button className="ai" disabled={busy} onClick={suggest}>{busy ? 'Thinking...' : 'Suggest settings with AI'}</button>}
      {note && <p className="note">{note}</p>}
      {kind !== 'trigger' && <button className="danger" onClick={() => removeNode(node.id)}>Delete node</button>}
    </aside>
  );
}
