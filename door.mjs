import { plainProgress } from './src/work-state.mjs';

function clip(value) {
  return String(value || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 120);
}

export function safeSnapshot(projects, runs) {
  const projectList = Array.isArray(projects) ? projects : [];
  const runList = Array.isArray(runs) ? runs : [];
  return {
    readOnly: true,
    projects: projectList.slice(0, 40).map(project => ({ id: clip(project?.id), name: clip(project?.name) })),
    runs: runList.slice(0, 40).map(run => {
      const progress = plainProgress(run || {});
      return { id: clip(run?.id), projectName: clip(run?.projectName), status: clip(run?.status), step: progress.index, tone: progress.tone };
    })
  };
}

const LOOK_TOOL = {
  name: 'orbit_status',
  description: 'Look at Orbit project names and where each run stands. This tool cannot start, change, merge, or discard work.',
  inputSchema: { type: 'object', properties: {} }
};

export function handleDoorMessage(message, snapshot) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const id = Object.hasOwn(message, 'id') ? message.id : null;
  if (message.method === 'notifications/initialized') return null;
  if (message.method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'orbit-door', version: '0.1.0' } } };
  }
  if (message.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: [LOOK_TOOL] } };
  if (message.method === 'tools/call') {
    if (message.params?.name !== 'orbit_status') {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: 'This door can only look.' } };
    }
    return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(snapshot) }], isError: false } };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'This door can only look.' } };
}
