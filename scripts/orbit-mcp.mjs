#!/usr/bin/env node
// Read-only MCP server (stdio) for a running Orbit control plane. It only sends
// GET requests to localhost and returns an allow-list of fields, so repository
// paths, prompts, logs, share links and credentials never reach the client.
import { createInterface } from 'node:readline';

const port = Number(process.env.ORBIT_PORT || process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const pick = (item, fields) => Object.fromEntries(fields.filter(key => item[key] !== undefined).map(key => [key, item[key]]));
const RUN_FIELDS = ['id', 'projectId', 'projectName', 'provider', 'model', 'status', 'gateStatus', 'executionMode', 'taskTitle', 'createdAt', 'finishedAt'];

async function get(path) {
  const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Orbit answered ${response.status}.`);
  return response.json();
}

const tools = {
  orbit_list_projects: {
    description: 'List Orbit projects with their status and next milestone.',
    run: async () => (await get('/api/projects')).map(project => pick(project, ['id', 'name', 'kind', 'status', 'progress', 'next', 'lastUpdatedAt']))
  },
  orbit_list_runs: {
    description: 'List the 30 most recent agent runs and their review state.',
    run: async () => (await get('/api/runs')).map(run => pick(run, RUN_FIELDS))
  },
  orbit_model_metrics: {
    description: 'Accepted, discarded and failed code runs per provider, model and skill.',
    run: () => get('/api/metrics/models')
  }
};

const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

async function handle({ id, method, params }) {
  if (id === undefined) return; // notifications need no answer
  if (method === 'initialize') return send({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'orbit', version: '0.1.0' } } });
  if (method === 'ping') return send({ id, result: {} });
  if (method === 'tools/list') return send({ id, result: { tools: Object.entries(tools).map(([name, tool]) => ({ name, description: tool.description, inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } })) } });
  if (method === 'tools/call') {
    const tool = Object.hasOwn(tools, params?.name) ? tools[params.name] : null;
    if (!tool) return send({ id, error: { code: -32602, message: 'Unknown tool.' } });
    try { return send({ id, result: { content: [{ type: 'text', text: JSON.stringify(await tool.run()) }] } }); }
    catch (error) { return send({ id, result: { isError: true, content: [{ type: 'text', text: `${error.message} Is Orbit running on port ${port}?` }] } }); }
  }
  send({ id, error: { code: -32601, message: 'Method not found.' } });
}

createInterface({ input: process.stdin }).on('line', line => {
  let message;
  try { message = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error.' } }); }
  if (message && typeof message === 'object') handle(message);
});
