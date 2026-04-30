import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentOptions, AgentResult } from './types.js';
import ora from 'ora';

/**
 * Claude Code CLI 封装
 *
 * 非交互模式: `claude -p "prompt" --output-format json`
 *   - Claude Code 使用 `-p/--print` 打印结果并退出
 *   - 会话 ID 可通过 JSON 输出获取
 *
 * 交互模式: `claude "prompt"`
 *   - Claude Code 默认启动交互会话，prompt 作为位置参数传入
 *
 * 恢复会话: `claude --resume <session-id>`
 *   - Claude Code 会恢复到之前的会话上下文
 */
export async function runClaude(options: AgentOptions): Promise<AgentResult> {
  const { projectRoot, prompt, interactive, resumeSessionId, fullAccess, permissionMode } = options;
  const startTime = Date.now();

  const args: string[] = [];

  if (resumeSessionId) {
    args.push('--resume', resumeSessionId);
  }

  if (permissionMode) {
    args.push('--permission-mode', permissionMode);
  }

  if (!interactive) {
    // 非交互模式：一次性执行
    args.push('-p', prompt, '--output-format', 'json');
    if (fullAccess) {
      args.push('--dangerously-skip-permissions');
    }
  } else {
    // 交互模式：传入初始 prompt，用户接管
    if (prompt) {
      args.push(prompt);
    }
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
        output: interactive ? undefined : (stdout || stderr),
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
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';

  // Claude Code 会话存储在 ~/.claude/projects/<sanitized-project-path>/
  const claudeDir = path.join(homeDir, '.claude', 'projects');
  if (!fs.existsSync(claudeDir)) return undefined;

  const normalizedProjectRoot = path.resolve(projectRoot);
  const projectKey = normalizedProjectRoot.replace(/[^\w.-]/g, '-');
  const projectDir = path.join(claudeDir, projectKey);

  try {
    // 优先读取当前项目下最新的 *.jsonl 会话记录文件
    if (fs.existsSync(projectDir)) {
      const entries = fs.readdirSync(projectDir);
      const jsonlSessions = entries
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => ({
          sessionId: name.slice(0, -'.jsonl'.length),
          mtime: fs.statSync(path.join(projectDir, name)).mtime.getTime(),
        }))
        .sort((a, b) => b.mtime - a.mtime);

      if (jsonlSessions[0]?.sessionId) return jsonlSessions[0].sessionId;
    }

    // 兼容回退：若匹配不到项目目录，返回全局最新项目下最新会话
    const projectEntries = fs.readdirSync(claudeDir)
      .map((name: string) => ({
        name,
        mtime: fs.statSync(path.join(claudeDir, name)).mtime.getTime(),
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const { name } of projectEntries) {
      const dir = path.join(claudeDir, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      const entries = fs.readdirSync(dir);
      const jsonl = entries
        .filter((file) => file.endsWith('.jsonl'))
        .map((file) => ({
          sessionId: file.slice(0, -'.jsonl'.length),
          mtime: fs.statSync(path.join(dir, file)).mtime.getTime(),
        }))
        .sort((a, b) => b.mtime - a.mtime);
      if (jsonl[0]?.sessionId) return jsonl[0].sessionId;
    }

    return undefined;
  } catch {
    return undefined;
  }
}
