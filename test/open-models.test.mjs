import { describe, expect, it } from 'vitest';
import { pickOpenModel, safeOpenModelName } from '../open-models.mjs';
import { pageOpenPlan } from '../desk-shell.mjs';

describe('open models', () => {
  it('picks a small open model for a small computer and a code model when there is room', () => {
    expect(pickOpenModel(8).id).toBe('llama3.2:3b');
    expect(pickOpenModel(16).id).toBe('qwen2.5-coder:7b');
    expect(pickOpenModel(32).id).toBe('qwen2.5-coder:14b');
    expect(safeOpenModelName('qwen2.5-coder:7b')).toBe('qwen2.5-coder:7b');
    expect(safeOpenModelName('../secret')).toBe('');
  });

  it('opens the Ollama download page on Windows, Mac, and Linux', () => {
    expect(pageOpenPlan('win32', 'https://ollama.com/download/OllamaSetup.exe').command).toBe('cmd');
    expect(pageOpenPlan('darwin', 'https://ollama.com/download').command).toBe('open');
    expect(pageOpenPlan('linux', 'https://ollama.com/download').command).toBe('xdg-open');
    expect(pageOpenPlan('linux', 'file:///tmp/x')).toBeNull();
  });
});
