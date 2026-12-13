'use client';
import { useEffect, useRef } from 'react';
import { useWF } from '@/store/useWorkflowStore';

export interface Proposal { nodeId: string; diagnosis: string; patch: Record<string, unknown> }

export default function TerminalPanel({ proposal, healing, onHeal, onApply, onDismiss }: {
  proposal: Proposal | null; healing: boolean; onHeal: () => void; onApply: () => void; onDismiss: () => void;
}) {
  const logs = useWF((s) => s.logs);
  const runStatus = useWF((s) => s.runStatus);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [logs]);
  return (
    <section className="terminal" aria-label="Run output">
      <div className="term-bar">
        <strong>Run output</strong>
        {runStatus && <span className={`pill ${runStatus}`}>{runStatus}</span>}
        {runStatus === 'failed' && !proposal && <button className="ai small" disabled={healing} onClick={onHeal}>{healing ? 'Diagnosing...' : 'Diagnose with AI'}</button>}
      </div>
      {proposal && (
        <div className="proposal">
          <p><strong>Diagnosis:</strong> {proposal.diagnosis || 'No cause found.'}</p>
          {Object.keys(proposal.patch).length > 0
            ? <p className="muted small">Proposed change to {proposal.nodeId}: <code>{JSON.stringify(proposal.patch).slice(0, 240)}</code></p>
            : <p className="muted small">No settings change fixes this. Check the node inputs.</p>}
          <div className="row">
            {Object.keys(proposal.patch).length > 0 && <button className="primary small" onClick={onApply}>Apply and re-run</button>}
            <button className="link" onClick={onDismiss}>Dismiss</button>
          </div>
        </div>
      )}
      <div className="log">
        {logs.length === 0 && <p className="muted">Nothing has run yet. Press Run to start.</p>}
        {logs.map((l) => <div key={l.id} className={`line ${l.kind}`}>{l.text}</div>)}
        <div ref={end} />
      </div>
    </section>
  );
}
