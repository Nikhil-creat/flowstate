"use client";

import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(process.env.NEXT_PUBLIC_WS_URL ?? "http://localhost:4000", {
      transports: ["websocket"],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
  }
  return socket;
}

export function joinWorkflowRoom(workflowId: string) {
  getSocket().emit("join:workflow", { workflowId });
}

export function leaveWorkflowRoom(workflowId: string) {
  getSocket().emit("leave:workflow", { workflowId });
}
