import chalk from 'chalk';
import { spawn } from 'node:child_process';
import type { AgentType } from '../core/types.js';
import {
  readConfig,
  readSessions,
} from '../core/storage.js';
import { createAgentRunner } from '../agent/factory.js';
import { log } from '../utils/logger.js';

export async function resumeCommand(
  projectRoot: string,
  sessionId?: string,
): Promise<void> {
  const config = readConfig(projectRoot);
  if (!config) {
    log.error('项目尚未初始化。');
    process.exit(1);
  }

  // 如果没有提供 sessionId，列出可用会话让用户选择
  if (!sessionId) {
    const sessions = readSessions(projectRoot);
    if (!sessions || sessions.sessions.length === 0) {
      log.error('没有可恢复的会话记录。');
      return;
    }

    log.title('可用会话');
    console.log();

    for (let i = 0; i < sessions.sessions.length; i++) {
      const s = sessions.sessions[i];
      const typeLabel: Record<string, string> = {
        init: '初始化',
        scaffold: '框架',
        plan: '计划',
        exec: '执行',
      };
      console.log(
        `  ${chalk.bold(String(i + 1).padStart(2))}. ` +
          `${s.id.substring(0, 16)}... ` +
          chalk.dim(`[${typeLabel[s.type] || s.type}]`) +
          (s.featureName ? ` ${s.featureName}` : '') +
          chalk.dim(` (${s.agent})`),
      );
    }

    log.dim('\n使用: auto-code resume <会话ID>');
    log.dim('或直接使用 Agent CLI 恢复:');
    if (config.agent === 'claude') {
      log.dim('  claude --resume <会话ID>');
    } else {
      log.dim('  codex --resume <会话ID>');
    }
    return;
  }

  // 恢复指定会话
  log.title(`恢复会话`);
  log.info(`会话 ID: ${chalk.bold(sessionId)}`);
  log.info(`Agent: ${config.agent === 'claude' ? 'Claude Code' : 'Codex'}`);

  log.blank();
  log.phase('启动', 'Agent 会话恢复中...\n');

  const runner = createAgentRunner(config.agent);
  const result = await runner.run({
    projectRoot,
    prompt: '', // resume 模式不需要新 prompt
    interactive: true,
    resumeSessionId: sessionId,
  });

  log.blank();
  if (result.sessionId) {
    log.success(`会话已恢复: ${chalk.bold(result.sessionId)}`);
  }
  log.success('会话已结束');
}
