import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentType } from '../core/types.js';

export interface ExtractedPlan {
  found: boolean;
  planMarkdown: string;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

export interface PlanExtractionResult {
  plan: ExtractedPlan | null;
  debugLogPath: string;
  error?: string;
}

interface ClaudePlanCandidate {
  source: 'exit_plan_tool' | 'write_plan_file';
  toolName: string;
  path?: string;
  content: string;
  length: number;
  sha256: string;
}

const PLAN_EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    found: { type: 'boolean' },
    planMarkdown: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    reason: { type: 'string' },
  },
  required: ['found', 'planMarkdown', 'confidence', 'reason'],
};

export async function extractPlanFromSession(options: {
  agent: AgentType;
  projectRoot: string;
  sessionId: string;
}): Promise<PlanExtractionResult> {
  const debug: Record<string, unknown> = {
    agent: options.agent,
    projectRoot: options.projectRoot,
    sessionId: options.sessionId,
    startedAt: new Date().toISOString(),
  };

  const sessionLog = findSessionLog(options.agent, options.projectRoot, options.sessionId);
  debug.sessionLogPath = sessionLog;
  if (!sessionLog) {
    return finishExtraction(options.projectRoot, debug, null, '未找到 Agent 会话日志文件');
  }

  const lines = readJsonl(sessionLog);
  debug.sessionLogLineCount = lines.length;

  if (options.agent === 'claude') {
    const candidates = extractClaudePlanCandidates(lines);
    debug.planCandidates = candidates.map((candidate) => ({
      source: candidate.source,
      toolName: candidate.toolName,
      path: candidate.path,
      length: candidate.length,
      sha256: candidate.sha256,
      preview: candidate.content.slice(0, 240),
    }));
    debug.interruptedAfterPlan = hasClaudeInterruptionAfterPlan(lines);

    if (candidates.length > 0) {
      const selected = candidates[0];
      debug.selectedPlanSource = selected.source;
      debug.selectedPlanLength = selected.length;
      debug.selectedPlanSha256 = selected.sha256;

      return finishExtraction(options.projectRoot, debug, {
        found: true,
        planMarkdown: selected.content,
        confidence: 'high',
        reason: `已从 Claude 结构化工具调用中提取开发计划（${selected.toolName}）`,
      });
    }
  }

  const transcript = buildTranscript(options.agent, lines);
  debug.transcriptLength = transcript.length;
  debug.transcriptPreview = transcript.slice(0, 4000);
  if (!transcript.trim()) {
    return finishExtraction(options.projectRoot, debug, null, '会话日志中未抽取到 user/agent 对话内容');
  }

  const extraction = await extractPlanWithAgent(options.agent, options.projectRoot, transcript, debug);
  if (!extraction) {
    return finishExtraction(options.projectRoot, debug, null, '二次 Agent 未返回可解析的计划提取结果');
  }
  return finishExtraction(options.projectRoot, debug, extraction);
}

export function findSessionLog(
  agent: AgentType,
  projectRoot: string,
  sessionId: string,
): string | null {
  return agent === 'codex'
    ? findCodexSessionLog(sessionId)
    : findClaudeSessionLog(projectRoot, sessionId);
}

function buildTranscript(agent: AgentType, lines: unknown[]): string {
  return agent === 'codex'
    ? buildCodexTranscript(lines)
    : buildClaudeTranscript(lines);
}

function buildCodexTranscript(lines: unknown[]): string {
  const chunks: string[] = [];
  for (const line of lines) {
    const item = line as {
      type?: string;
      payload?: {
        type?: string;
        message?: string;
        phase?: string;
      };
    };
    if (item.type !== 'event_msg') continue;
    if (item.payload?.type === 'user_message' && item.payload.message) {
      chunks.push(`USER:\n${item.payload.message}`);
    }
    if (item.payload?.type === 'agent_message' && item.payload.message) {
      chunks.push(`AGENT(${item.payload.phase || ''}):\n${item.payload.message}`);
    }
  }
  return chunks.map((chunk) => `${chunk}\n---`).join('\n');
}

function buildClaudeTranscript(lines: unknown[]): string {
  const chunks: string[] = [];
  for (const line of lines) {
    const item = line as {
      type?: string;
      message?: {
        role?: string;
        content?: unknown;
      };
      role?: string;
      content?: unknown;
    };
    const role = item.message?.role || item.role;
    if (role !== 'user' && role !== 'assistant') continue;

    const content = contentToText(item.message?.content ?? item.content);
    if (!content) continue;

    chunks.push(`${role === 'user' ? 'USER' : 'AGENT'}:\n${content}`);
  }
  return chunks.map((chunk) => `${chunk}\n---`).join('\n');
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      const obj = part as { type?: string; text?: string; content?: string };

      // Only keep meaningful conversational text to avoid drowning extraction
      // in large tool outputs (e.g. file dumps, local command logs).
      if (obj.type === 'text' && typeof obj.text === 'string') return obj.text;

      // Keep AskUserQuestion answer summaries which are returned as tool_result content.
      if (
        obj.type === 'tool_result'
        && typeof obj.content === 'string'
        && obj.content.startsWith('User has answered your questions:')
      ) {
        return obj.content;
      }

      // Backward compatibility for payloads without explicit type.
      if (!obj.type && typeof obj.text === 'string') return obj.text;
      return '';
    })
    .map((text) => text.trim())
    .filter((text) =>
      text
      && !text.startsWith('<local-command-caveat>')
      && !text.startsWith('<command-name>/')
      && !text.startsWith('<local-command-stdout>')
      && !text.startsWith('<command-message>')
      && !text.startsWith('<command-args>'))
    .join('\n');
}

function extractClaudePlanCandidates(lines: unknown[]): ClaudePlanCandidate[] {
  const candidates: ClaudePlanCandidate[] = [];
  const seenHashes = new Set<string>();

  for (const line of lines) {
    const item = line as {
      message?: {
        role?: string;
        content?: unknown;
      };
    };
    if (item.message?.role !== 'assistant' || !Array.isArray(item.message.content)) continue;

    for (const part of item.message.content) {
      if (!part || typeof part !== 'object') continue;
      const tool = part as {
        type?: string;
        name?: string;
        input?: {
          plan?: unknown;
          file_path?: unknown;
          content?: unknown;
        };
      };
      if (tool.type !== 'tool_use') continue;

      const planFromExit = tool.name === 'ExitPlanMode'
        ? normalizePlanContent(tool.input?.plan)
        : '';
      if (planFromExit) {
        pushPlanCandidate(candidates, seenHashes, {
          source: 'exit_plan_tool',
          toolName: 'ExitPlanMode',
          content: planFromExit,
        });
      }

      const filePath = typeof tool.input?.file_path === 'string' ? tool.input.file_path : '';
      const planFromWrite = tool.name === 'Write'
        && isClaudePlanFilePath(filePath)
        ? normalizePlanContent(tool.input?.content)
        : '';
      if (planFromWrite) {
        pushPlanCandidate(candidates, seenHashes, {
          source: 'write_plan_file',
          toolName: 'Write',
          path: filePath,
          content: planFromWrite,
        });
      }
    }
  }

  candidates.sort((a, b) => candidatePriority(a) - candidatePriority(b));
  return candidates;
}

function normalizePlanContent(value: unknown): string {
  if (typeof value !== 'string') return '';
  const content = value.trim();
  return isLikelyPlanMarkdown(content) ? content : '';
}

function isLikelyPlanMarkdown(content: string): boolean {
  if (content.length < 200) return false;
  if (!content.includes('\n')) return false;
  const hasHeading = /^#\s+/m.test(content) || /^##\s+/m.test(content);
  if (!hasHeading) return false;

  const signals = ['开发计划', '实现步骤', '测试', '风险', 'API', '文件清单'];
  return signals.some((signal) => content.includes(signal));
}

function isClaudePlanFilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.includes('/.claude/plans/') && normalized.endsWith('.md');
}

function pushPlanCandidate(
  candidates: ClaudePlanCandidate[],
  seenHashes: Set<string>,
  input: Omit<ClaudePlanCandidate, 'length' | 'sha256'>,
): void {
  const sha256 = hashText(input.content);
  if (seenHashes.has(sha256)) return;
  seenHashes.add(sha256);
  candidates.push({
    ...input,
    length: input.content.length,
    sha256,
  });
}

function candidatePriority(candidate: ClaudePlanCandidate): number {
  return candidate.source === 'exit_plan_tool' ? 0 : 1;
}

function hasClaudeInterruptionAfterPlan(lines: unknown[]): boolean {
  let foundPlan = false;
  for (const line of lines) {
    const item = line as {
      message?: {
        role?: string;
        content?: unknown;
      };
    };
    if (!Array.isArray(item.message?.content)) continue;

    for (const part of item.message.content) {
      if (!part || typeof part !== 'object') continue;
      const obj = part as {
        type?: string;
        name?: string;
        text?: unknown;
        content?: unknown;
        input?: { plan?: unknown; file_path?: unknown; content?: unknown };
      };
      if (
        obj.type === 'tool_use'
        && (
          (obj.name === 'ExitPlanMode' && normalizePlanContent(obj.input?.plan))
          || (obj.name === 'Write'
            && typeof obj.input?.file_path === 'string'
            && isClaudePlanFilePath(obj.input.file_path)
            && normalizePlanContent(obj.input?.content))
        )
      ) {
        foundPlan = true;
      }

      if (foundPlan && obj.type === 'text' && typeof obj.text === 'string') {
        if (obj.text.includes('[Request interrupted by user for tool use]')) return true;
      }
      if (foundPlan && obj.type === 'tool_result' && typeof obj.content === 'string') {
        if (obj.content.includes("doesn't want to proceed with this tool use")) return true;
      }
    }
  }
  return false;
}

function hashText(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

async function extractPlanWithAgent(
  agent: AgentType,
  projectRoot: string,
  transcript: string,
  debug: Record<string, unknown>,
): Promise<ExtractedPlan | null> {
  return agent === 'codex'
    ? extractPlanWithCodex(projectRoot, transcript, debug)
    : extractPlanWithClaude(projectRoot, transcript, debug);
}

async function extractPlanWithCodex(
  projectRoot: string,
  transcript: string,
  debug: Record<string, unknown>,
): Promise<ExtractedPlan | null> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-code-plan-'));
  const schemaPath = path.join(tempDir, 'schema.json');
  const outputPath = path.join(tempDir, 'output.json');
  fs.writeFileSync(schemaPath, JSON.stringify(PLAN_EXTRACTION_SCHEMA), 'utf-8');
  debug.extractor = {
    command: 'codex',
    schemaPath,
    outputPath,
  };

  const prompt = buildExtractionPrompt(transcript);
  const result = await runProcess('codex', [
    'exec',
    '--sandbox',
    'read-only',
    '--ephemeral',
    '--output-schema',
    schemaPath,
    '--output-last-message',
    outputPath,
    prompt,
  ], projectRoot);

  debug.extractorResult = {
    success: result.success,
    stdoutPreview: result.stdout.slice(0, 8000),
    stderrPreview: result.stderr.slice(0, 8000),
    outputFileExists: fs.existsSync(outputPath),
  };

  if (!result.success || !fs.existsSync(outputPath)) return null;
  const output = fs.readFileSync(outputPath, 'utf-8');
  debug.extractorOutput = output;
  return parseExtractedPlan(output);
}

async function extractPlanWithClaude(
  projectRoot: string,
  transcript: string,
  debug: Record<string, unknown>,
): Promise<ExtractedPlan | null> {
  const schema = JSON.stringify(PLAN_EXTRACTION_SCHEMA);
  const prompt = buildExtractionPrompt(transcript);
  debug.extractor = {
    command: 'claude',
    outputFormat: 'json',
  };
  const result = await runProcess('claude', [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--json-schema',
    schema,
    '--permission-mode',
    'plan',
    '--no-session-persistence',
  ], projectRoot);

  debug.extractorResult = {
    success: result.success,
    stdoutPreview: result.stdout.slice(0, 8000),
    stderrPreview: result.stderr.slice(0, 8000),
  };

  if (!result.success || !result.stdout.trim()) return null;

  const parsed = parseJsonObject(result.stdout);
  const content = extractClaudeJsonSchemaResult(parsed) || result.stdout;
  debug.extractorOutput = content;
  return parseExtractedPlan(content);
}

function buildExtractionPrompt(transcript: string): string {
  return `下面是一段 Agent 交互会话 transcript。请识别其中最终确认的功能开发计划。

要求：
1. 如果存在最终确认的功能开发计划，found=true，planMarkdown 返回完整 Markdown 计划。
2. 如果只有草稿、闲聊、问题确认，或没有计划，found=false 且 planMarkdown 为空字符串。
3. 如果有多版计划，选择用户最后确认或 Agent 最终整理出的版本。
4. 不要编造 transcript 中不存在的内容。

Transcript:
${transcript}`;
}

function parseExtractedPlan(content: string): ExtractedPlan | null {
  const parsed = parseJsonObject(content);
  return normalizeExtractedPlan(parsed);
}

function normalizeExtractedPlan(parsed: unknown): ExtractedPlan | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Partial<ExtractedPlan>;
  if (typeof obj.found !== 'boolean') return null;
  if (typeof obj.planMarkdown !== 'string') return null;
  if (obj.confidence !== 'high' && obj.confidence !== 'medium' && obj.confidence !== 'low') {
    return null;
  }
  if (typeof obj.reason !== 'string') return null;
  return {
    found: obj.found,
    planMarkdown: obj.planMarkdown,
    confidence: obj.confidence,
    reason: obj.reason,
  };
}

function parseJsonObject(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function extractClaudeJsonSchemaResult(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as {
    structured_output?: unknown;
    result?: unknown;
    content?: unknown;
  };
  const structured = normalizeExtractedPlan(obj.structured_output);
  if (structured) return JSON.stringify(structured);
  if (typeof obj.result === 'string') return obj.result;
  if (typeof obj.content === 'string') return obj.content;
  return null;
}

function readJsonl(filePath: string): unknown[] {
  try {
    return fs.readFileSync(filePath, 'utf-8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

function findCodexSessionLog(sessionId: string): string | null {
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';
  const sessionsDir = path.join(homeDir, '.codex', 'sessions');
  return findFirstFile(sessionsDir, (filePath) =>
    path.basename(filePath).includes(sessionId) && filePath.endsWith('.jsonl'));
}

function findClaudeSessionLog(projectRoot: string, sessionId: string): string | null {
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';
  const projectsDir = path.join(homeDir, '.claude', 'projects');
  const normalizedProjectRoot = path.resolve(projectRoot);
  const projectKey = normalizedProjectRoot.replace(/[^\w.-]/g, '-');
  const preferred = path.join(projectsDir, projectKey, `${sessionId}.jsonl`);
  if (fs.existsSync(preferred)) return preferred;

  return findFirstFile(projectsDir, (filePath) =>
    path.basename(filePath) === `${sessionId}.jsonl`);
}

function finishExtraction(
  projectRoot: string,
  debug: Record<string, unknown>,
  plan: ExtractedPlan | null,
  error?: string,
): PlanExtractionResult {
  debug.completedAt = new Date().toISOString();
  debug.error = error;
  debug.result = plan;

  const debugDir = path.join(projectRoot, '.auto-code', 'debug');
  fs.mkdirSync(debugDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const debugLogPath = path.join(debugDir, `plan-extraction-${timestamp}.json`);
  fs.writeFileSync(debugLogPath, JSON.stringify(debug, null, 2), 'utf-8');

  return {
    plan,
    debugLogPath,
    error,
  };
}

function findFirstFile(
  rootDir: string,
  predicate: (filePath: string) => boolean,
): string | null {
  if (!fs.existsSync(rootDir)) return null;
  let result: string | null = null;

  const walk = (dir: string): void => {
    if (result) return;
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
      } else if (entry.isFile() && predicate(fullPath)) {
        result = fullPath;
        return;
      }
      if (result) return;
    }
  };

  walk(rootDir);
  return result;
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
): Promise<{ success: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    let stdout = '';
    let stderr = '';
    proc.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString();
    });
    proc.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString();
    });
    proc.on('close', (code) => {
      resolve({ success: code === 0, stdout, stderr });
    });
    proc.on('error', (err) => {
      resolve({ success: false, stdout, stderr: err.message });
    });
  });
}
