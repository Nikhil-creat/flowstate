import type { Graph } from '../shared/types';

export const TEMPLATES: { id: string; name: string; description: string; graph: Graph }[] = [
  {
    id: 'webhook-summary',
    name: 'Webhook to AI summary to Slack',
    description: 'Summarizes any webhook payload with AI and posts it to Slack.',
    graph: {
      nodes: [
        { id: 'n1', type: 'trigger', data: { sample: { body: { text: 'Order #1042 was refunded after a delivery delay.' } } }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'llm', data: { prompt: 'Summarize this event in two sentences: {{trigger.body}}' }, position: { x: 280, y: 0 } },
        { id: 'n3', type: 'notify', data: { url: '{{secrets.SLACK_URL}}', message: '{{nodes.n2.text}}' }, position: { x: 560, y: 0 } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }, { id: 'e2', source: 'n2', target: 'n3' }],
    },
  },
  {
    id: 'check-and-approve',
    name: 'Health check with approval',
    description: 'Calls a URL; if it fails, asks a person to approve before alerting.',
    graph: {
      nodes: [
        { id: 'n1', type: 'trigger', data: {}, position: { x: 0, y: 60 } },
        { id: 'n2', type: 'http', data: { url: 'https://example.com', allowError: true, retries: 2 }, position: { x: 280, y: 60 } },
        { id: 'n3', type: 'condition', data: { expression: '{{nodes.n2.status}} != 200' }, position: { x: 560, y: 60 } },
        { id: 'n4', type: 'approval', data: { message: 'Site looks down. Send the alert?' }, position: { x: 840, y: 0 } },
        { id: 'n5', type: 'notify', data: { url: '{{secrets.SLACK_URL}}', message: 'Site check failed with status {{nodes.n2.status}}' }, position: { x: 1120, y: 0 } },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' }, { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n4', sourceHandle: 'true' }, { id: 'e4', source: 'n4', target: 'n5' },
      ],
    },
  },
  {
    id: 'knowledge-qa',
    name: 'Ask your documents',
    description: 'Searches your uploaded knowledge and answers with AI. Trigger input: {"question": "..."}',
    graph: {
      nodes: [
        { id: 'n1', type: 'trigger', data: { sample: { question: 'What is our refund policy?' } }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'rag', data: { query: '{{trigger.question}}', k: 4 }, position: { x: 280, y: 0 } },
        { id: 'n3', type: 'llm', data: { prompt: 'Answer using only this context: {{nodes.n2.matches}}\n\nQuestion: {{trigger.question}}' }, position: { x: 560, y: 0 } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }, { id: 'e2', source: 'n2', target: 'n3' }],
    },
  },
];
