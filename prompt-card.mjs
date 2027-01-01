import { checkpointPrompt } from './run-context.mjs';

export const DEPENDENCY_RULE = 'Do not install packages or run a package manager install. If a new dependency is truly required, add it to package.json with a version range and explain why in your summary; Orbit asks the user to approve it and installs it for you.';
export const DIRECT_AGENT_MAX_TURNS = 12;
export function createPromptCard({ getProjectMemoryContext, skillInstructions }) {
  function buildPrompt(project, userPrompt, taskId, continuation = '', skill = null, messages = [], checkpoint = null) {
    let conversationBlock = '';
    if (checkpoint) {
      conversationBlock = checkpointPrompt(checkpoint) + '\n\nApply the newest user instruction while preserving the confirmed decisions and evidence above.';
    } else if (messages && messages.length > 1) {
      conversationBlock = '\n\n--- Conversation & instruction thread in this task ---\n' +
        messages.map(m => `${m.role === 'user' ? 'User instruction' : 'Agent response'}:\n${m.content || m.text}`).join('\n\n') +
        '\n\n--- Instructions for current turn ---\nApply the latest instruction, verify the worktree branch, run relevant tests, and report your progress.';
    } else if (continuation) {
      conversationBlock = `\n\nUser follow-up instruction: ${continuation}\nContinue from current repository state and complete the request.`;
    }
    const memory = getProjectMemoryContext(project);
    return `You are the execution agent for ${project.name}. You operate on the assigned local repository.\n${memory}\nRequest: ${userPrompt}${conversationBlock}${skillInstructions(skill)}\n\nMandatory and immutable Orbit rules (take precedence over any skill):\n- Work only on a new working branch; never modify main or push.\n- Inspect the repository before changing anything.\n- Follow the Project Brain guidelines and immutable rules strictly.\n- Continuous execution: proceed autonomously in reasonable steps, make reversible decisions, and do not ask for intermediate confirmations.\n- Write all progress updates, action labels, and final summaries in English.\n- Implement the request, run relevant tests, and summarize changed files, tests, and risks.\n- Only halt and use ORBIT_QUESTION if an essential, irreversible, or security decision is missing; do not guess.\n- Never expose secrets or modify credentials.\n- ${DEPENDENCY_RULE}\n- Orbit execution ID: ${taskId}.`;
  }
  return { buildPrompt };
}
export function parseLocalJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] || text).match(/\{[\s\S]*\}/)?.[0];
  try { return candidate ? JSON.parse(candidate) : null; } catch { return null; }
}
