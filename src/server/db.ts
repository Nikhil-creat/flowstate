import { PrismaClient } from '@prisma/client';
export const prisma = new PrismaClient();
export const audit = (workspaceId: string | null, userId: string | null, action: string, meta?: object) =>
  prisma.auditLog.create({ data: { workspaceId, userId, action, meta: meta as any } }).catch(() => {});
