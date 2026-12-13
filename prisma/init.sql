-- Optional, run once after `npm run db:push` for fast similarity search at scale:
CREATE INDEX IF NOT EXISTS docchunk_embedding_hnsw ON "DocChunk" USING hnsw (embedding vector_cosine_ops);
