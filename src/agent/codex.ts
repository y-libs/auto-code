import { spawn } from 'node:child_process';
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
