import type { AgentOptions, AgentResult } from './types.js';
import { runClaude } from './claude.js';
import { runCodex } from './codex.js';

export function createAgentRunner(type: AgentOptions['type']) {
  const runner = type === 'claude' ? runClaude : runCodex;
  return {
    run: (options: Omit<AgentOptions, 'type'>): Promise<AgentResult> =>
      runner({ ...options, type }),
    name: type,
  };
}
