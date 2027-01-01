import { existsSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';

export const DEPLOYMENT_TARGETS = {
  vercel: {
    label: 'Vercel',
    description: 'Next.js, React, and frontend applications.',
    envKey: 'VERCEL_TOKEN'
  },
  netlify: {
    label: 'Netlify',
    description: 'Static sites and JAMstack applications.',
    envKey: 'NETLIFY_AUTH_TOKEN'
  },
  cloudflare: {
    label: 'Cloudflare Pages',
    description: 'Static sites deployed to Cloudflare’s global network.',
    envKey: 'CLOUDFLARE_API_TOKEN'
  },
  railway: {
    label: 'Railway',
    description: 'Full-stack applications, services, and workers.',
    envKey: 'RAILWAY_TOKEN'
  },
  custom: {
    label: 'Custom command',
    description: 'Run an approved local deploy command, such as npm run deploy.'
  }
};

export function safeDeploymentDirectory(project, value) {
  const relativeDirectory = String(value || 'dist').trim();
  if (!relativeDirectory || relativeDirectory.length > 160 || relativeDirectory.includes('\0')) throw new Error('Provide a valid build output folder.');
  const outputDirectory = resolve(project.repoPath, relativeDirectory);
  if (relative(project.repoPath, outputDirectory).startsWith('..') || relative(project.repoPath, outputDirectory) === '') throw new Error('The build output folder must be inside the connected repository.');
  if (!existsSync(outputDirectory) || !statSync(outputDirectory).isDirectory()) throw new Error(`Build output folder not found: ${relativeDirectory}. Run the project build first.`);
  return { relativeDirectory, outputDirectory };
}

export function safeCloudflareProjectName(value, fallback) {
  const candidate = String(value || fallback || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(candidate)) throw new Error('Cloudflare project names must contain 3–63 lowercase letters, numbers, or hyphens.');
  return candidate;
}

export function safeCustomDeploymentCommand(value) {
  const command = String(value || '').trim();
  if (!command || command.length > 240 || /[;&|`$<>\n\r]/.test(command)) throw new Error('Use one local command without shell operators. Example: npm run deploy');
  const parts = command.split(/\s+/);
  if (!['npm', 'pnpm', 'yarn', 'bun', 'npx', 'node'].includes(parts[0])) throw new Error('Custom deployment commands must start with npm, pnpm, yarn, bun, npx, or node.');
  return { command, executable: parts[0], args: parts.slice(1) };
}

export function deploymentTargetStatus(target) {
  const definition = DEPLOYMENT_TARGETS[target];
  return {
    id: target,
    label: definition.label,
    description: definition.description,
    ready: target === 'custom' || Boolean(process.env[definition.envKey]),
    requirement: target === 'custom' ? 'A safe local deploy command.' : `${definition.envKey} in Orbit’s local .env file.`
  };
}

