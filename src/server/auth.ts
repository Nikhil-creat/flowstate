import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

export type Role = 'viewer' | 'editor' | 'admin';
const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };
export interface AuthUser { id: string; workspaceId: string; role: Role }

declare global { namespace Express { interface Request { user?: AuthUser } } }

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error('JWT_SECRET must be set (16+ chars)');
  return s;
};
export const sign = (u: AuthUser) => jwt.sign(u, secret(), { expiresIn: '7d' });
export const verifyToken = (t: string) => jwt.verify(t, secret()) as AuthUser & jwt.JwtPayload;

export const auth = (min: Role = 'viewer') => (req: Request, res: Response, next: NextFunction) => {
  try {
    const p = verifyToken((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (RANK[p.role] < RANK[min]) return void res.status(403).json({ error: `requires ${min} role` });
    req.user = { id: p.id, workspaceId: p.workspaceId, role: p.role };
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized' });
  }
};
