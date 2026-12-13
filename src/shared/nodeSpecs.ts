import type { NodeType } from './types';

export interface Field { key: string; label: string; kind: 'text' | 'area' | 'json' | 'bool' | 'number'; hint?: string }
export interface NodeSpec { label: string; desc: string; fields: Field[] }

export const NODE_SPECS: Record<NodeType, NodeSpec> = {
  trigger: { label: 'Trigger', desc: 'Start of the workflow. Output is the trigger payload (webhook body, cron time, or manual input).', fields: [{ key: 'sample', label: 'Sample input (JSON, used by the Run button)', kind: 'json', hint: '{"question": "..."}' }] },
  http: { label: 'HTTP request', desc: 'Calls a public URL. Output: {status, body}.', fields: [
    { key: 'url', label: 'URL', kind: 'text' }, { key: 'method', label: 'Method', kind: 'text', hint: 'GET' },
    { key: 'headers', label: 'Headers (JSON)', kind: 'json' }, { key: 'body', label: 'Body', kind: 'json' }] },
  llm: { label: 'AI prompt', desc: 'Calls an LLM. Output: {text, json?}. Use {{nodes.ID.field}} in the prompt.', fields: [
    { key: 'system', label: 'System prompt', kind: 'area' }, { key: 'prompt', label: 'Prompt', kind: 'area' },
    { key: 'json', label: 'Return JSON', kind: 'bool' }, { key: 'model', label: 'Model override', kind: 'text' }] },
  code: { label: 'Code', desc: 'Runs JavaScript in an isolated sandbox. Read `input`, then `return` a value.', fields: [
    { key: 'code', label: 'JavaScript', kind: 'area', hint: 'return { n: input.trigger.n * 2 };' }] },
  condition: { label: 'Condition', desc: 'Branches on "a == b", "a > b", "a contains b". Handles: true / false.', fields: [
    { key: 'expression', label: 'Expression', kind: 'text', hint: '{{nodes.http1.status}} == 200' }] },
  loop: { label: 'For each', desc: 'Maps a template over a list. Use {{item}} and {{index}}. Output: {results}.', fields: [
    { key: 'items', label: 'Items', kind: 'text', hint: '{{nodes.http1.body.items}}' }, { key: 'template', label: 'Template', kind: 'json' }] },
  delay: { label: 'Wait', desc: 'Pauses the run (max 25 seconds).', fields: [{ key: 'ms', label: 'Milliseconds', kind: 'number' }] },
  approval: { label: 'Approval', desc: 'Pauses the run until a person approves it.', fields: [{ key: 'message', label: 'Message', kind: 'text' }] },
  rag: { label: 'Knowledge search', desc: 'Searches uploaded documents. Output: {matches: string[]}.', fields: [
    { key: 'query', label: 'Query', kind: 'text' }, { key: 'k', label: 'Results', kind: 'number' }] },
  agent: { label: 'AI agent', desc: 'LLM that can call tools (http_get, rag_search) in a loop. Output: {answer, steps}.', fields: [
    { key: 'goal', label: 'Goal', kind: 'area' }, { key: 'maxSteps', label: 'Max steps (<=8)', kind: 'number' }] },
  notify: { label: 'Notify', desc: 'Posts a message to a Slack or Discord webhook URL.', fields: [
    { key: 'url', label: 'Webhook URL', kind: 'text', hint: '{{secrets.SLACK_URL}}' }, { key: 'message', label: 'Message', kind: 'area' }] },
  subflow: { label: 'Sub-workflow', desc: 'Runs another workflow and returns its outputs.', fields: [
    { key: 'workflowId', label: 'Workflow ID', kind: 'text' }, { key: 'input', label: 'Input (JSON)', kind: 'json' }] },
};

export const COMMON_FIELDS: Field[] = [
  { key: 'retries', label: 'Retries', kind: 'number' },
  { key: 'backoffMs', label: 'Backoff (ms)', kind: 'number' },
  { key: 'timeoutMs', label: 'Timeout (ms)', kind: 'number' },
];

export function describeNodes(): string {
  return (Object.entries(NODE_SPECS) as [NodeType, NodeSpec][])
    .map(([t, s]) => `- ${t}: ${s.desc} data keys: ${s.fields.map((f) => f.key).join(', ') || '(none)'}`).join('\n');
}
