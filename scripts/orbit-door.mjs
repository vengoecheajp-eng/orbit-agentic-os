import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { handleDoorMessage, safeSnapshot } from '../door.mjs';

const data = resolve(process.env.ORBIT_DATA_DIR || join(process.cwd(), 'data'));

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

function loadSnapshot() {
  const projects = readJson(join(data, 'projects.json'));
  const runsDir = join(data, 'runs');
  const runs = existsSync(runsDir)
    ? readdirSync(runsDir).filter(name => name.endsWith('.json')).flatMap(name => { const run = readJson(join(runsDir, name)); return run ? [run] : []; })
    : [];
  return safeSnapshot(projects, runs);
}

const lines = createInterface({ input: process.stdin });
lines.on('line', line => {
  if (!line.trim() || line.length > 20000) return;
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const reply = handleDoorMessage(message, loadSnapshot());
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
});
