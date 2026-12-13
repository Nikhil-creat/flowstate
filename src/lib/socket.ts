import { io, Socket } from 'socket.io-client';
import { API, getToken } from './api';
import { useWF } from '@/store/useWorkflowStore';

let sock: Socket | null = null;

export function connectSocket() {
  if (sock) return sock;
  sock = io(API, { auth: { token: getToken() } });
  sock.on('event', ({ runId, event }) => {
    const s = useWF.getState();
    if (s.runId === runId) s.applyEvent(event);
  });
  sock.on('history', ({ runId, events }) => {
    const s = useWF.getState();
    if (s.runId !== runId) return;
    s.resetRun();
    events.forEach((e: any) => useWF.getState().applyEvent(e));
  });
  return sock;
}
export const joinRun = (id: string) => connectSocket().emit('join', id);
export function disconnectSocket() { sock?.disconnect(); sock = null; }
