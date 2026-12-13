'use client';
import { useCallback, useEffect, useState } from 'react';
import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider } from '@xyflow/react';
import { api, setToken } from '@/lib/api';
import { connectSocket, disconnectSocket, joinRun } from '@/lib/socket';
import { useWF } from '@/store/useWorkflowStore';
import { NODE_SPECS } from '@/shared/nodeSpecs';
import { NODE_TYPES } from '@/shared/types';
import CustomNode from './CustomNode';
import ConfigDrawer from './ConfigDrawer';
import Sidebar, { type Wf } from './Sidebar';
import TerminalPanel, { type Proposal } from './TerminalPanel';
import CommandPalette, { type Cmd } from './CommandPalette';

const nodeTypes = { flow: CustomNode };

function Inner() {
  const nodes = useWF((s) => s.nodes);
  const edges = useWF((s) => s.edges);
  const name = useWF((s) => s.name);
  const { onNodesChange, onEdgesChange, onConnect, select, snapshot, setName } = useWF.getState();
  const [list, setList] = useState<Wf[]>([]);
  const [wf, setWf] = useState<Wf | null>(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const [prompt, setPrompt] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [healing, setHealing] = useState(false);
  const [palette, setPalette] = useState(false);

  const say = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(''), 3200); }, []);
  const fail = useCallback((e: unknown) => {
    const m = (e as Error).message;
    if (/unauthorized/i.test(m)) { setToken(null); location.reload(); return; }
    say(m);
  }, [say]);
  const refresh = useCallback(async () => { const l = await api('/api/workflows'); setList(l); return l as Wf[]; }, []);
  const open = useCallback(async (id: string) => {
    const w = await api(`/api/workflows/${id}`);
    setWf(w); useWF.getState().load(w.id, w.name, w.graph); setProposal(null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        let l = await refresh();
        if (!l.length) { const w = await api('/api/workflows', { method: 'POST', body: { name: 'My first workflow' } }); l = await refresh(); await open(w.id); } else await open(l[0].id);
        connectSocket();
      } catch (e) { fail(e); }
    })();
  }, [refresh, open, fail]);

  const save = useCallback(async (quiet = false) => {
    if (!wf) return null;
    try {
      const s = useWF.getState();
      const w = await api(`/api/workflows/${wf.id}`, { method: 'PUT', body: { name: s.name, graph: s.toGraph() } });
      setWf(w); refresh(); if (!quiet) say('Saved'); return w;
    } catch (e) { fail(e); return null; }
  }, [wf, refresh, say, fail]);

  const run = useCallback(async () => {
    if (!wf) return;
    setBusy('run');
    try {
      if (!(await save(true))) return;
      const sample = useWF.getState().nodes.find((n) => (n.data as any).kind === 'trigger')?.data.sample;
      const { runId } = await api(`/api/workflows/${wf.id}/run`, { method: 'POST', body: { input: typeof sample === 'object' ? sample : {} } });
      useWF.getState().beginRun(runId); setProposal(null); joinRun(runId);
    } catch (e) { fail(e); } finally { setBusy(''); }
  }, [wf, save, fail]);

  const create = async (nameIn: string, graph?: unknown) => {
    try { const w = await api('/api/workflows', { method: 'POST', body: { name: nameIn, graph } }); await refresh(); await open(w.id); } catch (e) { fail(e); }
  };
  const generate = async () => {
    if (prompt.trim().length < 5) return;
    setBusy('ai');
    try { useWF.getState().setGraph(await api('/api/ai/generate-workflow', { method: 'POST', body: { prompt } })); say('Draft ready. Check each node, then save.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const meta = async (patch: Partial<Wf>) => {
    if (!wf) return;
    try { const w = await api(`/api/workflows/${wf.id}`, { method: 'PUT', body: patch }); setWf(w); refresh(); say('Settings saved'); } catch (e) { fail(e); }
  };
  const rollback = async (v: number) => { if (!wf) return; try { await api(`/api/workflows/${wf.id}/rollback/${v}`, { method: 'POST' }); await open(wf.id); say(`Restored v${v} as a new version`); } catch (e) { fail(e); } };
  const replay = async (id: string) => {
    try {
      const r = await api(`/api/runs/${id}`); const s = useWF.getState();
      s.beginRun(id); s.resetRun();
      r.events.forEach((e: any, i: number) => setTimeout(() => useWF.getState().applyEvent(e.payload), i * 300));
    } catch (e) { fail(e); }
  };
  const rerun = async (id: string) => { try { const { runId } = await api(`/api/runs/${id}/replay`, { method: 'POST' }); useWF.getState().beginRun(runId); joinRun(runId); } catch (e) { fail(e); } };
  const heal = async () => {
    const runId = useWF.getState().runId; if (!runId) return;
    setHealing(true);
    try { setProposal(await api('/api/ai/heal', { method: 'POST', body: { runId } })); } catch (e) { fail(e); } finally { setHealing(false); }
  };
  const applyFix = async () => {
    if (!proposal) return;
    const s = useWF.getState(); s.snapshot(); s.patchNode(proposal.nodeId, proposal.patch); setProposal(null); await run();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? '');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? useWF.getState().redo() : useWF.getState().undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const commands: Cmd[] = [
    { label: 'Run workflow', run },
    { label: 'Save workflow', run: () => void save() },
    { label: 'Undo', run: () => useWF.getState().undo() },
    { label: 'Redo', run: () => useWF.getState().redo() },
    { label: 'New workflow', run: () => void create('Untitled workflow') },
    ...NODE_TYPES.filter((t) => t !== 'trigger').map((t) => ({ label: `Add node: ${NODE_SPECS[t].label}`, run: () => useWF.getState().addNode(t) })),
    ...list.map((w) => ({ label: `Open: ${w.name}`, run: () => void open(w.id) })),
  ];

  return (
    <div className="app">
      <header className="top">
        <span className="logo">FlowState</span>
        <select aria-label="Workflow" value={wf?.id ?? ''} onChange={(e) => open(e.target.value).catch(fail)}>{list.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <input className="name" aria-label="Workflow name" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="spacer" />
        <button onClick={() => create('Untitled workflow')}>New</button>
        <button onClick={() => useWF.getState().undo()}>Undo</button>
        <button onClick={() => useWF.getState().redo()}>Redo</button>
        <button onClick={() => save()}>Save</button>
        <button className="primary" disabled={busy === 'run'} onClick={run}>Run</button>
        <button className="link" onClick={() => setPalette(true)} title="Ctrl/Cmd + K">Commands</button>
        <button className="link" onClick={() => { disconnectSocket(); setToken(null); location.reload(); }}>Sign out</button>
      </header>

      <form className="aibar" onSubmit={(e) => { e.preventDefault(); generate(); }}>
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Describe a workflow" placeholder="Describe a workflow: when a webhook arrives, summarize it with AI and post it to Slack" />
        <button className="ai" disabled={busy === 'ai'}>{busy === 'ai' ? 'Drafting...' : 'Build it with AI'}</button>
      </form>

      <div className="main">
        <Sidebar wf={wf} say={say} onMeta={meta} onRollback={rollback} onReplay={replay} onRerun={rerun}
          onTemplate={(t) => create(t.name, t.graph)} />
        <div className="canvas">
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            onNodeClick={(_, n) => select(n.id)} onPaneClick={() => select(null)} onNodeDragStart={() => snapshot()} fitView minZoom={0.3}>
            <Background gap={22} size={1.2} color="#2A4A7A" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable maskColor="rgba(11,27,51,.8)" nodeColor="#6CB4FF" />
          </ReactFlow>
        </div>
        <ConfigDrawer />
      </div>

      <TerminalPanel proposal={proposal} healing={healing} onHeal={heal} onApply={applyFix} onDismiss={() => setProposal(null)} />
      {palette && <CommandPalette items={commands} onClose={() => setPalette(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

export default function Builder() { return <ReactFlowProvider><Inner /></ReactFlowProvider>; }
