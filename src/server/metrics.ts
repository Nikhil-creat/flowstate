import client from 'prom-client';

export const register = client.register;
client.collectDefaultMetrics();
export const runsTotal = new client.Counter({ name: 'flowstate_runs_total', help: 'Finished runs', labelNames: ['status'] });
export const nodeSeconds = new client.Histogram({ name: 'flowstate_node_seconds', help: 'Node duration', labelNames: ['type', 'status'], buckets: [0.05, 0.25, 1, 3, 10, 30] });
export const aiCalls = new client.Counter({ name: 'flowstate_ai_calls_total', help: 'AI helper calls', labelNames: ['kind'] });
