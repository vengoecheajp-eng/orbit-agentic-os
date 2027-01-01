export function telegramDependencyCode(run) {
  return run.id.slice(0, 8);
}

export function telegramDependencyToken(run) {
  return String(run?.dependencyRequest?.hash || '').slice(0, 6);
}

export function telegramDependencyMessage(run, project) {
  const request = run.dependencyRequest;
  const lines = [];
  for (const plan of request.setupPlans || []) {
    lines.push(`+ ${plan.ecosystem}: ${plan.command.join(' ')} (in ${plan.directory === project.repoPath ? 'project root' : plan.directory})`);
  }
  for (const item of request.manifests || []) {
    for (const entry of item.added) {
      const info = request.registry?.[entry.lookupId];
      const flag = info?.found === false ? ' ⚠️ not found on the public registry' : entry.source !== 'registry' ? ` ⚠️ from ${entry.source}` : '';
      lines.push(`+ ${entry.name} ${entry.spec} (${item.ecosystem})${flag}`);
    }
    for (const entry of item.changed) lines.push(`~ ${entry.name} ${entry.from} → ${entry.to} (${item.ecosystem})`);
    for (const script of item.scripts) lines.push(`⚠️ install script "${script.name}": ${script.to.slice(0, 80)}`);
    if (item.raw) lines.push(`± ${item.path} (${item.raw.isNew ? 'new file' : `+${item.raw.added}/−${item.raw.removed} lines`})`);
  }
  const shown = lines.slice(0, 15);
  if (lines.length > shown.length) shown.push(`…and ${lines.length - shown.length} more (see Orbit).`);
  const code = telegramDependencyCode(run);
  return `📦 ${project.name}: the agent wants dependency changes. Nothing is installed yet.\n\n${shown.join('\n')}${request.installError ? `\n\n❌ Last install failed: ${request.installError.summary}` : ''}\n\nApprove safely (install scripts disabled): /approve ${code} ${telegramDependencyToken(run)}\nExplicitly allow package scripts: /approve ${code} ${telegramDependencyToken(run)} scripts\nReject: /reject ${code} optional note for the agent`;
}
