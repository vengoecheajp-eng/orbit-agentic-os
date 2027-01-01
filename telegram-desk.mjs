export function createTelegramDesk({ readProjects }) {
  function telegramProjectAndPrompt(messageBody) {
    const projects = readProjects();
    if (!projects.length) throw new Error('No projects are configured in Orbit.');
    const source = String(messageBody || '').trim().replace(/^\/(?:task|run|execute)\s+/i, '');
    const separator = source.indexOf(':');
    if (separator <= 0) {
      throw new Error('No task was started. Use “project: instruction”, for example “my-app: fix the login button”.');
    }
    const candidate = source.slice(0, separator).trim().toLowerCase();
    const prompt = source.slice(separator + 1).trim();
    const project = projects.find(item => item.id.toLowerCase() === candidate || item.name.toLowerCase() === candidate);
    if (!project) {
      throw new Error(`I could not find that project. Use /projects to see the available project names.`);
    }
    if (!prompt) throw new Error('Type an instruction after the project name.');
    return { project, prompt };
  }
  function telegramProjectsSummary() {
    const projects = readProjects();
    if (!projects.length) return 'No projects are configured in Orbit yet.';
    return `Projects available in Orbit:\n${projects.map(project => `• ${project.name}`).join('\n')}\n\nTo start work, send: project: instruction`;
  }
  function isTelegramProjectTask(messageBody) {
    const source = String(messageBody || '').trim().replace(/^\/(?:task|run|execute)\s+/i, '');
    const separator = source.indexOf(':');
    if (separator <= 0) return false;
    const candidate = source.slice(0, separator).trim().toLowerCase();
    return readProjects().some(project => project.id.toLowerCase() === candidate || project.name.toLowerCase() === candidate);
  }
  function telegramProjectContext() {
    return readProjects().slice(0, 12).map(project => ({
      name: project.name,
      status: project.status || 'unknown',
      summary: String(project.summary || 'No summary.').slice(0, 500),
      next: String(project.next || 'No milestone set.').slice(0, 300),
      progress: Number(project.progress || 0)
    }));
  }

  return { isTelegramProjectTask, telegramProjectAndPrompt, telegramProjectContext, telegramProjectsSummary };
}
