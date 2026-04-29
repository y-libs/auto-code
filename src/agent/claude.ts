import { spawn } from 'node:child_process';
import type { AgentOptions, AgentResult } from './types.js';
import ora from 'ora';

/**
 * Claude Code CLI 封装
 *
 * 交互模式: `claude -p "prompt"` (通过 stdin 管道)
 *   - Claude Code 支持通过 `-p` 传入 prompt，进入交互模式时用户直接操作
 *   - 会话 ID 可通过 `--output-format json` 的输出获取
 *
 * 恢复会话: `claude --resume <session-id>`
 *   - Claude Code 会恢复到之前的会话上下文
 */
export async function runClaude(options: AgentOptions): Promise<AgentResult> {
  const { projectRoot, prompt, interactive, resumeSessionId } = options;
  const startTime = Date.now();

  const args: string[] = [];

  if (resumeSessionId) {
    args.push('--resume', resumeSessionId);
  }

  if (!interactive) {
    // 非交互模式：一次性执行
    args.push('-p', prompt, '--output-format', 'json', '--no-input');
  } else {
    // 交互模式：传入初始 prompt，用户接管
    args.push('-p', prompt);
  }

  return new Promise((resolve) => {
    const spinner = !interactive
      ? ora('Agent 执行中...').start()
      : null;

    const proc = spawn('claude', args, {
      cwd: projectRoot,
      stdio: interactive ? 'inherit' : ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    let stdout = '';
    let stderr = '';

    if (!interactive) {
      proc.stdout?.on('data', (data: Buffer) => {
        stdout += data.toString();
      });
      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });
    }

    proc.on('close', (code) => {
      const duration = Date.now() - startTime;
      spinner?.stop();

      let sessionId: string | undefined;

      // 尝试从输出中提取会话 ID
      if (resumeSessionId) {
        sessionId = resumeSessionId;
      } else if (!interactive && stdout) {
        sessionId = extractClaudeSessionId(stdout);
      }

      // 交互模式下，尝试从 Claude Code 的会话历史获取最新 session ID
      if (interactive && !sessionId) {
        sessionId = getLatestClaudeSession(projectRoot);
      }

      resolve({
        success: code === 0,
        sessionId,
        output: interactive ? undefined : stdout,
        duration,
      });
    });

    proc.on('error', (err) => {
      spinner?.stop();
      resolve({
        success: false,
        output: err.message,
        duration: Date.now() - startTime,
      });
    });
  });
}

/**
 * 尝试从 JSON 输出中提取 Claude 会话 ID
 */
function extractClaudeSessionId(output: string): string | undefined {
  try {
    // Claude Code JSON 输出可能包含 session_id
    const lines = output.split('\n');
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        if (obj.session_id) return obj.session_id;
        if (obj.sessionId) return obj.sessionId;
      } catch {
        // 非 JSON 行，跳过
      }
    }
    // 尝试整体解析
    const obj = JSON.parse(output);
    return obj.session_id || obj.sessionId;
  } catch {
    return undefined;
  }
}

/**
 * 获取 Claude Code 在该项目中最新的会话 ID
 */
function getLatestClaudeSession(projectRoot: string): string | undefined {
  const fs = require('node:fs');
  const path = require('node:path');
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';

  // Claude Code 会话存储在 ~/.claude/projects/<project-hash>/
  const claudeDir = path.join(homeDir, '.claude', 'projects');
  if (!fs.existsSync(claudeDir)) return undefined;

  // 找到该项目相关的会话目录
  try {
    const entries = fs.readdirSync(claudeDir);
    // 按修改时间排序，取最新的
    const sorted = entries
      .map((name: string) => ({
        name,
        mtime: fs.statSync(path.join(claudeDir, name)).mtime.getTime(),
      }))
      .sort((a: { mtime: number }, b: { mtime: number }) => b.mtime - a.mtime);

    // 返回最新的会话目录名作为 session ID
    return sorted[0]?.name;
  } catch {
    return undefined;
  }
}
