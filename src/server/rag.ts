import { randomUUID } from 'node:crypto';
import { prisma } from './db';
import { chunkText, embed } from './ai/embed';

const vec = (v: number[]) => `[${v.join(',')}]`;

export async function ingest(workspaceId: string, source: string, text: string): Promise<number> {
  const chunks = chunkText(text).slice(0, 400);
  for (const content of chunks) {
    await prisma.$executeRawUnsafe(
      'INSERT INTO "DocChunk"(id,"workspaceId",source,content,embedding) VALUES ($1,$2,$3,$4,$5::vector)',
      randomUUID(), workspaceId, source, content, vec(await embed(content)),
    );
  }
  return chunks.length;
}

export async function search(workspaceId: string, query: string, k: number): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<{ content: string }[]>(
    'SELECT content FROM "DocChunk" WHERE "workspaceId"=$1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT $3',
    workspaceId, vec(await embed(query)), k,
  );
  return rows.map((r) => r.content);
}
