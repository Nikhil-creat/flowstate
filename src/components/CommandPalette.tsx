'use client';
import { useEffect, useRef, useState } from 'react';

export interface Cmd { label: string; run: () => void }

export default function CommandPalette({ items, onClose }: { items: Cmd[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const shown = items.filter((c) => c.label.toLowerCase().includes(q.toLowerCase())).slice(0, 9);
  const go = (c?: Cmd) => { if (c) { onClose(); c.run(); } };
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Commands" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={ref} value={q} placeholder="Type a command or node name" onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, shown.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            if (e.key === 'Enter') go(shown[i]);
          }} />
        <ul>{shown.map((c, n) => <li key={c.label} className={n === i ? 'on' : ''} onMouseEnter={() => setI(n)} onClick={() => go(c)}>{c.label}</li>)}
          {shown.length === 0 && <li className="muted">No matching command</li>}</ul>
      </div>
    </div>
  );
}
