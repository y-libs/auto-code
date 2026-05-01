import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentOptions, AgentResult } from './types.js';
import ora from 'ora';

/**
 * Codex CLI 封装
 *
 * Codex (OpenAI) 的调用方式:
 *   - `codex "prompt"` — 非交互执行
 *   - `codex --full-auto "prompt"` — 全自动模式
 *   - 会话恢复: codex 使用 conversation ID
 *   - Codex CLI 当前无原生 plan permission mode，相关约束通过 prompt 表达
 */
export async function runCodex(options: AgentOptions): Promise<AgentResult> {
  const { projectRoot, prompt, interactive, resumeSessionId } = options;
  const startTime = Date.now();

  const args: string[] = [];

  if (resumeSessionId) {
    // Codex 恢复会话的参数（取决于具体 CLI 实现）
    args.push('--resume', resumeSessionId);
  }

  if (!interactive) {
    args.push('--full-auto', prompt);
  } else {
    args.push(prompt);
  }

  return new Promise((resolve) => {
    const spinner = !interactive
      ? ora('Agent 执行中...').start()
      : null;

    const proc = spawn('codex', args, {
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
      if (resumeSessionId) {
        sessionId = resumeSessionId;
      } else {
        // 尝试从输出中提取会话 ID
        sessionId = extractCodexSessionId(stdout);
      }
      if (interactive && !sessionId) {
        sessionId = getLatestCodexSession(projectRoot);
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

function extractCodexSessionId(output: string): string | undefined {
  try {
    const match = output.match(/session[_-]?id[:\s]+([a-zA-Z0-9_-]+)/i);
    return match?.[1];
  } catch {
    return undefined;
  }
}

function getLatestCodexSession(projectRoot: string): string | undefined {
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';
  const sessionsDir = path.join(homeDir, '.codex', 'sessions');
  if (!fs.existsSync(sessionsDir)) return undefined;

  const normalizedProjectRoot = path.resolve(projectRoot);
  const candidates: Array<{ sessionId: string; mtime: number }> = [];

  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;

      const session = readCodexSessionMeta(fullPath);
      if (session?.cwd !== normalizedProjectRoot || !session.id) continue;

      try {
        candidates.push({
          sessionId: session.id,
          mtime: fs.statSync(fullPath).mtime.getTime(),
        });
      } catch {
        // Ignore unreadable files.
      }
    }
  };

  walk(sessionsDir);
  candidates.sort((a, b) => b.mtime - a.mtime);
  return candidates[0]?.sessionId;
}

function readCodexSessionMeta(filePath: string): { id?: string; cwd?: string } | null {
  try {
    const firstLine = fs.readFileSync(filePath, 'utf-8').split('\n')[0];
    if (!firstLine) return null;
    const obj = JSON.parse(firstLine) as {
      type?: string;
      payload?: { id?: string; cwd?: string };
    };
    if (obj.type !== 'session_meta') return null;
    return {
      id: obj.payload?.id,
      cwd: obj.payload?.cwd ? path.resolve(obj.payload.cwd) : undefined,
    };
  } catch {
    return null;
  }
}
