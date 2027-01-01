export function createMemoryNote(tools) {
  const {
    MAX_PROJECT_MEMORY_BYTES,
    atomicReplaceFile,
    getProjectMemoryPath,
    readProjectMemoryRecord,
    unsafeProjectMemory
  } = tools;
  function readProjectMemory(project) {
    return readProjectMemoryRecord(project).content;
  }

  function updateProjectMemory(project, newContent, { expectedIdentity = null } = {}) {
    const content = String(newContent || '');
    if (!content.trim()) throw unsafeProjectMemory('memory content cannot be empty.');
    if (Buffer.byteLength(content, 'utf8') > MAX_PROJECT_MEMORY_BYTES) throw unsafeProjectMemory('memory content exceeds the 1 MB safety limit.');
    const current = expectedIdentity ? { identity: expectedIdentity } : readProjectMemoryRecord(project);
    atomicReplaceFile(getProjectMemoryPath(project), content, { expectedIdentity: current.identity });
    return true;
  }

  function appendCompletedFeatureToMemory(project, run) {
    try {
      const record = readProjectMemoryRecord(project);
      let content = record.content;
      const dateStr = new Date().toISOString().slice(0, 10);
      const cleanPrompt = String(run.prompt || '').slice(0, 120).replace(/\r?\n/g, ' ');
      const entry = `- [${dateStr}] ${run.provider.toUpperCase()} (${run.id.slice(0, 8)}): ${cleanPrompt} (Approved & Merged)`;
      if (content.includes(entry)) return;

      const targetHeading = '## 5. Approved Decisions & Completed Features';
      if (content.includes(targetHeading)) {
        content = content.replace(targetHeading, `${targetHeading}\n${entry}`);
      } else {
        content += `\n\n${targetHeading}\n${entry}\n`;
      }
      updateProjectMemory(project, content, { expectedIdentity: record.identity });
    } catch (err) {
      console.error('[Memory] Error appending completed feature to memory:', err.message);
    }
  }

  function getProjectMemoryContext(project) {
    try {
      const content = readProjectMemory(project);
      if (!content) return '';
      return `\n\n[Project Brain & Immutable Memory]:\n${content.slice(0, 3500)}\n[End of Project Memory]\n`;
    } catch { return ''; }
  }

  return { appendCompletedFeatureToMemory, getProjectMemoryContext, readProjectMemory, updateProjectMemory };
}
