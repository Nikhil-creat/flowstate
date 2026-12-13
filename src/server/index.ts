import 'dotenv/config';
import http from 'node:http';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import IORedis from 'ioredis';
import { Server } from 'socket.io';
import { verifyToken } from './auth';
import { prisma } from './db';
import { EVENT_CHANNEL, REDIS_URL } from './queue';
import { errorHandler, router } from './routes';
import { startTelemetry } from './telemetry';

async function main() {
  await startTelemetry('flowstate-api');
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) throw new Error('Set JWT_SECRET (16+ chars) in .env');

  const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin }));
  app.use(express.json({ limit: '1mb' }));
  app.use(router);
  app.use(errorHandler);

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin } });
  io.use((socket, next) => {
    try { socket.data.user = verifyToken(String(socket.handshake.auth?.token ?? '')); next(); } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (socket) => {
    socket.on('join', async (runId: string) => {
      const run = await prisma.run.findFirst({ where: { id: String(runId), workflow: { workspaceId: socket.data.user.workspaceId } }, include: { events: { orderBy: { seq: 'asc' } } } });
      if (!run) return;
      socket.join(`run:${run.id}`);
      socket.emit('history', { runId: run.id, events: run.events.map((e) => e.payload) });
    });
  });

  const sub = new IORedis(REDIS_URL);
  await sub.subscribe(EVENT_CHANNEL);
  sub.on('message', (_c, msg) => {
    const { runId, event } = JSON.parse(msg);
    io.to(`run:${runId}`).emit('event', { runId, event });
  });

  const port = Number(process.env.API_PORT ?? 4000);
  server.listen(port, () => console.log(`flowstate api on :${port}`));
}
main().catch((e) => { console.error(e); process.exit(1); });
