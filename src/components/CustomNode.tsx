'use client';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_SPECS } from '@/shared/nodeSpecs';
import type { NodeType } from '@/shared/types';
import { useWF } from '@/store/useWorkflowStore';
import { api } from '@/lib/api';

const summary = (kind: NodeType, d: Record<string, any>) => {
  const f = NODE_SPECS[kind].fields[0];
  const v = f ? d[f.key] : '';
  return typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
};

export default function CustomNode({ id, data, selected }: NodeProps) {
  const kind = (data as any).kind as NodeType;
  const status = useWF((s) => s.status[id]);
  const runId = useWF((s) => s.runId);
  const spec = NODE_SPECS[kind];
  if (!spec) return null;
  return (
    <div className={`node ${status ?? ''} ${selected ? 'sel' : ''} k-${kind}`}>
      {kind !== 'trigger' && <Handle type="target" position={Position.Left} />}
      <div className="node-head"><span className="node-kind">{spec.label}</span><span className="node-id">{id}</span></div>
      <div className="node-body">{summary(kind, data as any) || <em>not configured</em>}</div>
      {status && <div className="node-status">{status}</div>}
      {status === 'waiting' && runId && (
        <button className="primary small nodrag" onClick={() => api(`/api/runs/${runId}/approve`, { method: 'POST', body: { nodeId: id } }).catch((e) => useWF.getState().log('err', e.message))}>Approve</button>
      )}
      {kind === 'condition' ? (
        <>
          <Handle type="source" position={Position.Right} id="true" style={{ top: '35%' }} className="h-true" />
          <Handle type="source" position={Position.Right} id="false" style={{ top: '70%' }} className="h-false" />
          <span className="h-label t">yes</span><span className="h-label f">no</span>
        </>
      ) : <Handle type="source" position={Position.Right} />}
    </div>
  );
}
