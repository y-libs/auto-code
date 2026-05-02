import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import inquirer from 'inquirer';
import chalk from 'chalk';
import ora from 'ora';
import type { AgentType, ProjectConfig, Feature } from '../core/types.js';
import {
  ensureDir,
  writeConfig,
  writeFeatures,
  writeMd,
  getAutoCodeDir,
  getPlansDir,
  writeStatus,
  addSession,
} from '../core/storage.js';
import { buildInitChatPrompt, buildInitFromCodePrompt } from '../utils/templates.js';
import { createAgentRunner } from '../agent/factory.js';
import { log } from '../utils/logger.js';
import type { AgentResult } from '../agent/types.js';

const COMMON_RULES = [
  'TypeScript strict mode',
  'ESLint + Prettier 代码规范',
  'RESTful API 设计',
  'Prisma ORM',
  'Jest 单元测试',
  'Docker 容器化',
  'CI/CD 自动化',
];

interface InitOptions {
  fromCode?: boolean;
}

interface ExtractedInit {
  config: {
    name: string;
    description: string;
    techStack: string[];
    rules: string[];
  };
  systemGoalMd: string;
  techRulesMd: string;
  projectSummary?: {
    existingFeatures: Array<{
      name: string;
      summary: string;
      evidence?: string[];
    }>;
  };
  features: Array<{
    name: string;
    description: string;
    priority: 'high' | 'medium' | 'low' | string;
    currentState?: 'implemented' | 'partial' | 'planned' | string;
    confidence?: 'high' | 'medium' | 'low' | string;
    evidence?: string[];
  }>;
}

export async function initCommand(projectRoot: string, options: InitOptions = {}): Promise<void> {
  let initialized = false;

  if (options.fromCode) {
    initialized = await initFromCodeCommand(projectRoot);
  } else {
    initialized = await initInteractiveCommand(projectRoot);
  }

  if (initialized) {
    await ensureGitInitialized(projectRoot);
  }
}

async function initInteractiveCommand(projectRoot: string): Promise<boolean> {
  log.title('AI 编程项目初始化');

  log.phase('Phase 1', '结构化信息收集\n');

  const { name } = await inquirer.prompt<{ name: string }>({
    type: 'input',
    name: 'name',
    message: '项目名称:',
    default: 'my-project',
    validate: (v: string) => (v.trim() ? true : '请输入项目名称'),
  });

  const { description } = await inquirer.prompt<{ description: string }>({
    type: 'input',
    name: 'description',
    message: '项目描述:',
    validate: (v: string) => (v.trim() ? true : '请输入项目描述'),
  });

  const { techStack } = await inquirer.prompt<{ techStack: string[] }>({
    type: 'input',
    name: 'techStack',
    message: '技术栈（逗号分隔）:',
    default: 'React, Node.js, TypeScript, PostgreSQL',
    filter: (v: string) => v.split(/[,，]/).map((s: string) => s.trim()).filter(Boolean),
  });

  const { agent } = await inquirer.prompt<{ agent: AgentType }>({
    type: 'list',
    name: 'agent',
    message: '选择 AI Agent:',
    choices: [
      { name: 'Claude Code', value: 'claude' },
      { name: 'Codex (OpenAI)', value: 'codex' },
    ],
    default: 'claude',
  });

  const { rules } = await inquirer.prompt<{ rules: string[] }>({
    type: 'checkbox',
    name: 'rules',
    message: '编码规则:',
    choices: COMMON_RULES,
  });

  const { customRules } = await inquirer.prompt<{ customRules: string[] }>({
    type: 'input',
    name: 'customRules',
    message: '自定义编码规则（分号分隔，回车跳过）:',
    default: '',
    filter: (v: string) =>
      v
        .split(/[;；]/)
        .map((s: string) => s.trim())
        .filter(Boolean),
  });

  const allRules = [...rules, ...customRules];

  const config: ProjectConfig = {
    name,
    description,
    techStack,
    agent,
    rules: allRules,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  log.blank();
  log.phase('Phase 2', 'AI 对话 — 深入讨论项目细节\n');
  log.dim('即将启动 AI Agent 会话，请在对话中完善项目信息。');
  log.dim('讨论完成后，请让 AI 按指定格式输出结构化内容。');
  log.dim('退出会话后将自动进入内容整理阶段。\n');

  const { proceed } = await inquirer.prompt<{ proceed: boolean }>({
    type: 'confirm',
    name: 'proceed',
    message: '是否启动 AI 对话？',
    default: true,
  });

  if (proceed) {
    const chatPrompt = buildInitChatPrompt(config);
    const runner = createAgentRunner(agent);

    log.dim('正在启动 Agent 会话...\n');
    const result = await runner.run({
      projectRoot,
      prompt: chatPrompt,
      interactive: true,
    });

    if (result.sessionId) {
      log.success(`会话 ID: ${result.sessionId}`);
    }
  }

  log.blank();
  log.phase('Phase 3', '整理项目信息\n');

  const techStackStr = techStack.join(', ');
  const rulesStr = allRules.map((r: string) => `- ${r}`).join('\n');

  const { systemGoal } = await inquirer.prompt<{ systemGoal: string }>({
    type: 'editor',
    name: 'systemGoal',
    message: '编辑系统目标（Markdown 格式）:',
    default: `# 系统目标\n\n## 核心价值\n${description}\n\n## 目标用户\n\n## 关键指标\n`,
  });

  const { techRules } = await inquirer.prompt<{ techRules: string }>({
    type: 'editor',
    name: 'techRules',
    message: '编辑开发规则（Markdown 格式）:',
    default: `# 开发规则\n\n## 技术栈\n${techStackStr}\n\n## 编码规范\n${rulesStr}\n\n## 架构规则\n`,
  });

  const { featuresRaw } = await inquirer.prompt<{ featuresRaw: string }>({
    type: 'editor',
    name: 'featuresRaw',
    message: '编辑功能列表（每行一个功能，格式: 名称 | 描述 | 优先级）:',
    default: '用户认证 | 用户注册、登录、权限管理 | high\n数据管理 | CRUD 基础数据管理 | high\n系统设置 | 系统参数配置 | medium',
  });

  const featureList: Feature[] = parseFeaturesRaw(featuresRaw);
  if (featureList.length === 0) {
    log.error('至少需要一个功能，请重新运行。');
    process.exit(1);
  }

  persistInitFiles(projectRoot, config, systemGoal, techRules, featureList);

  log.blank();
  log.title('初始化完成');
  log.success(`项目: ${chalk.bold(name)}`);
  log.success(`Agent: ${agent === 'claude' ? 'Claude Code' : 'Codex'}`);
  log.success(`技术栈: ${techStackStr}`);
  log.success(`编码规则: ${allRules.length} 条`);
  log.success(`功能列表: ${featureList.length} 个`);
  log.blank();
  log.info('下一步:');
  log.dim('  auto-code scaffold  — 搭建基础框架');
  log.dim('  auto-code status     — 查看项目状态');

  return true;
}

async function initFromCodeCommand(projectRoot: string): Promise<boolean> {
  log.title('AI 编程项目初始化（从代码）');

  const autoCodeDir = getAutoCodeDir(projectRoot);
  let shouldReplaceAutoCodeDir = false;
  if (fs.existsSync(autoCodeDir)) {
    log.warn(`检测到已存在目录: ${autoCodeDir}`);
    const { overwrite } = await inquirer.prompt<{ overwrite: boolean }>({
      type: 'confirm',
      name: 'overwrite',
      message: '继续将在确认写入时清空并重建 .auto-code 配置，是否继续？',
      default: false,
    });
    if (!overwrite) {
      log.info('已取消，未修改任何文件。');
      return false;
    }
    shouldReplaceAutoCodeDir = true;
  }

  const { agent } = await inquirer.prompt<{ agent: AgentType }>({
    type: 'list',
    name: 'agent',
    message: '选择 AI Agent:',
    choices: [
      { name: 'Claude Code', value: 'claude' },
      { name: 'Codex (OpenAI)', value: 'codex' },
    ],
    default: 'claude',
  });

  log.phase('Phase 1', '准备 Agent 自主仓库分析任务\n');
  const prompt = buildInitFromCodePrompt();
  const runner = createAgentRunner(agent);

  log.blank();
  log.phase('Phase 2', '调用 Agent 提取结构化初始化信息\n');
  const result = await runner.run({
    projectRoot,
    prompt,
    interactive: false,
    fullAccess: true,
  });

  const outputs = result.output ? [result.output] : [];
  let claudeSessionLogPath: string | null = null;
  let claudeSessionLogLength = 0;
  if (agent === 'claude' && result.sessionId) {
    const sessionLog = readClaudeSessionLog(projectRoot, result.sessionId);
    if (sessionLog) {
      claudeSessionLogPath = sessionLog.path;
      claudeSessionLogLength = sessionLog.content.length;
      outputs.push(sessionLog.content);
    }
  }

  const debugLog = writeInitFromCodeAgentDebugLog(projectRoot, {
    agent,
    result,
    claudeSessionLogPath,
    claudeSessionLogLength,
  });
  log.dim(`Agent 原始返回已写入: ${debugLog.path}`);

  if (!result.success || !result.output) {
    log.error('Agent 提取失败，未写入任何文件。');
    if (result.output) log.dim(result.output.slice(0, 500));
    process.exit(1);
  }

  const extracted = parseAndValidateExtracted(outputs.join('\n'));
  const now = new Date().toISOString();
  const config: ProjectConfig = {
    name: extracted.config.name,
    description: extracted.config.description,
    techStack: extracted.config.techStack,
    rules: extracted.config.rules,
    agent,
    createdAt: now,
    updatedAt: now,
  };

  const features: Feature[] = extracted.features.map((f, idx) => {
    const descriptionParts = [f.description.trim()];
    if (f.currentState) descriptionParts.push(`状态: ${normalizeCurrentStateLabel(f.currentState)}`);
    if (f.confidence) descriptionParts.push(`置信度: ${normalizeConfidence(f.confidence)}`);
    if (Array.isArray(f.evidence) && f.evidence.length > 0) {
      descriptionParts.push(`证据: ${f.evidence.slice(0, 3).join(', ')}`);
    }
    return {
      id: idx + 1,
      name: f.name,
      description: descriptionParts.join(' | '),
      priority: normalizePriority(f.priority),
      status: 'completed',
    };
  });

  log.blank();
  log.phase('Phase 3', '预览提取结果\n');
  log.info(`项目名: ${config.name}`);
  log.info(`技术栈: ${config.techStack.join(', ') || '（空）'}`);
  log.info(`规则数: ${config.rules.length}`);
  log.info(`功能数: ${features.length}`);
  if (extracted.projectSummary?.existingFeatures?.length) {
    log.info(`现有功能总结: ${extracted.projectSummary.existingFeatures.length} 项`);
    extracted.projectSummary.existingFeatures.slice(0, 5).forEach((f, idx) => {
      log.dim(`  [S${idx + 1}] ${f.name} - ${f.summary}`);
    });
  }
  features.slice(0, 5).forEach((f) => {
    log.dim(`  [${f.id}] ${f.name} (${f.priority}) - ${f.description}`);
  });
  if (features.length > 5) {
    log.dim(`  ... 还有 ${features.length - 5} 项`);
  }

  const { confirmWrite } = await inquirer.prompt<{ confirmWrite: boolean }>({
    type: 'confirm',
    name: 'confirmWrite',
    message: '确认写入 .auto-code 初始化文件？',
    default: true,
  });

  if (!confirmWrite) {
    log.info('已取消，未写入任何文件。');
    return false;
  }

  if (shouldReplaceAutoCodeDir) {
    fs.rmSync(autoCodeDir, { recursive: true, force: true });
  }

  persistInitFiles(projectRoot, config, extracted.systemGoalMd, extracted.techRulesMd, features);
  restoreInitFromCodeAgentDebugLog(debugLog);

  if (result.sessionId) {
    addSession(projectRoot, {
      id: result.sessionId,
      type: 'init',
      agent,
      createdAt: new Date().toISOString(),
    });
  }

  log.blank();
  log.title('初始化完成');
  log.success(`模式: ${chalk.bold('init --from-code')}`);
  log.success(`项目: ${chalk.bold(config.name)}`);
  log.success(`Agent: ${agent === 'claude' ? 'Claude Code' : 'Codex'}`);
  log.success(`规则: ${config.rules.length} 条`);
  log.success(`功能: ${features.length} 个`);
  log.blank();
  log.info('下一步:');
  log.dim('  auto-code scaffold  — 搭建基础框架');
  log.dim('  auto-code status     — 查看项目状态');

  return true;
}

async function ensureGitInitialized(projectRoot: string): Promise<void> {
  const gitDir = path.join(projectRoot, '.git');
  if (fs.existsSync(gitDir)) return;

  log.warn('当前工程未检测到 Git 仓库（缺少 .git 目录）。');
  const { initGit } = await inquirer.prompt<{ initGit: boolean }>({
    type: 'confirm',
    name: 'initGit',
    message: '是否立即执行 git init？',
    default: true,
  });

  if (!initGit) {
    log.info('已跳过 Git 初始化。');
    return;
  }

  try {
    execSync('git init', { cwd: projectRoot, stdio: 'ignore' });
    log.success('已执行 git init。');
  } catch {
    log.error('执行 git init 失败，请手动运行。');
  }
}

function parseFeaturesRaw(featuresRaw: string): Feature[] {
  const featureList: Feature[] = [];
  let idCounter = 0;
  for (const line of featuresRaw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('|').map((s: string) => s.trim());
    if (parts.length < 2) continue;
    idCounter++;
    const priority = ['high', 'medium', 'low'].includes(parts[2] || '')
      ? (parts[2] as Feature['priority'])
      : 'medium';
    featureList.push({
      id: idCounter,
      name: parts[0],
      description: parts[1] || '',
      priority,
      status: 'pending',
    });
  }
  return featureList;
}

function persistInitFiles(
  projectRoot: string,
  config: ProjectConfig,
  systemGoal: string,
  techRules: string,
  featureList: Feature[],
): void {
  log.blank();
  log.phase('Phase 4', '保存项目配置\n');
  const spinner = ora('写入文件...').start();

  ensureDir(getAutoCodeDir(projectRoot));
  ensureDir(getPlansDir(projectRoot));

  writeConfig(projectRoot, config);
  writeFeatures(projectRoot, { features: featureList });
  writeMd(`${getAutoCodeDir(projectRoot)}/system-goal.md`, systemGoal);
  writeMd(`${getAutoCodeDir(projectRoot)}/tech-rules.md`, techRules);
  writeStatus(projectRoot, {
    currentFeature: 0,
    totalFeatures: featureList.length,
    phase: 'init',
  });

  spinner.succeed('项目配置已保存');
}

function parseAndValidateExtracted(output: string): ExtractedInit {
  const data = findExtractedInitCandidate(output);
  if (!data) {
    log.error('Agent 输出不是可识别的初始化 JSON，初始化中止。');
    process.exit(1);
  }

  const configValue = (data.config ?? data.projectConfig) as Partial<ExtractedInit['config']> | undefined;
  const systemGoalValue = (data.systemGoalMd ?? data.systemGoal ?? data.system_goal_md) as string | undefined;
  const techRulesValue = (data.techRulesMd ?? data.techRules ?? data.tech_rules_md) as string | undefined;
  const featuresValue = (data.features ?? data.featureList ?? data.feature_list) as ExtractedInit['features'] | undefined;

  if (!configValue || !systemGoalValue || !techRulesValue || !Array.isArray(featuresValue)) {
    log.error('Agent 输出缺少必要字段（config/systemGoalMd/techRulesMd/features），初始化中止。');
    process.exit(1);
  }

  const cfg = configValue as ExtractedInit['config'];
  if (!cfg.name?.trim() || !cfg.description?.trim()) {
    log.error('Agent 输出的 config.name 或 config.description 为空，初始化中止。');
    process.exit(1);
  }

  if (!Array.isArray(cfg.techStack) || cfg.techStack.length === 0) {
    log.error('Agent 输出的 config.techStack 为空，初始化中止。');
    process.exit(1);
  }

  if (!Array.isArray(cfg.rules)) {
    log.error('Agent 输出的 config.rules 非数组，初始化中止。');
    process.exit(1);
  }

  const validFeatures = featuresValue
    .map((f) => ({
      name: String(f.name || '').trim(),
      description: String(f.description || '').trim(),
      priority: String(f.priority || 'medium').trim().toLowerCase(),
      currentState: String(f.currentState || '').trim().toLowerCase(),
      confidence: String(f.confidence || 'medium').trim().toLowerCase(),
      evidence: normalizeEvidencePaths(f.evidence),
    }))
    .filter((f) => f.name && f.description);

  if (validFeatures.length === 0) {
    log.error('Agent 输出的 features 为空或无有效项，初始化中止。');
    process.exit(1);
  }

  return {
    config: {
      name: cfg.name.trim(),
      description: cfg.description.trim(),
      techStack: dedupeStrings(cfg.techStack),
      rules: dedupeStrings(cfg.rules),
    },
    systemGoalMd: String(systemGoalValue).trim(),
    techRulesMd: String(techRulesValue).trim(),
    projectSummary: normalizeProjectSummary((data.projectSummary as ExtractedInit['projectSummary']) || undefined),
    features: validFeatures,
  };
}

function normalizeProjectSummary(
  summary: ExtractedInit['projectSummary'] | undefined,
): ExtractedInit['projectSummary'] | undefined {
  if (!summary || !Array.isArray(summary.existingFeatures)) return undefined;
  const existingFeatures = summary.existingFeatures
    .map((f) => ({
      name: String(f.name || '').trim(),
      summary: String(f.summary || '').trim(),
      evidence: normalizeEvidencePaths(f.evidence),
    }))
    .filter((f) => f.name && f.summary);

  if (existingFeatures.length === 0) return undefined;
  return { existingFeatures };
}

function normalizeEvidencePaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const cleaned = value
    .map((v) => String(v || '').trim())
    .filter((v) => v && !v.includes('\n'))
    .map((v) => v.replace(/^\.?\//, ''));
  return dedupeStrings(cleaned).slice(0, 3);
}

function findExtractedInitCandidate(output: string): Record<string, unknown> | null {
  const candidates: unknown[] = [];

  const wholeParsed = parseJsonLenient(output);
  if (wholeParsed !== null) candidates.push(wholeParsed);

  const payload = tryExtractJsonObject(output);
  if (payload) {
    const parsed = parseJsonLenient(payload);
    if (parsed !== null) candidates.push(parsed);
  }

  for (const line of output.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parsed = parseJsonLenient(trimmed);
    if (parsed !== null) candidates.push(parsed);
  }

  for (const candidate of candidates) {
    const found = searchExtractedInitInUnknown(candidate, 0);
    if (found) return found;
  }

  return null;
}

function parseJsonLenient(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    // ignore
  }

  const repaired = repairUnescapedInnerQuotes(text);
  if (repaired !== text) {
    try {
      return JSON.parse(repaired);
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * 修复 JSON 字符串中常见的未转义内部双引号：
 * 当处于字符串内，遇到 `"` 且其后不是 JSON 合法结束符（, } ] :）时，视为内部引号并转义。
 */
function repairUnescapedInnerQuotes(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (!inString) {
      out += ch;
      if (ch === '"') {
        inString = true;
        escaped = false;
      }
      continue;
    }

    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      out += ch;
      escaped = true;
      continue;
    }

    if (ch === '"') {
      const next = nextNonWhitespaceChar(input, i + 1);
      const isLikelyClose = next === ',' || next === '}' || next === ']' || next === ':' || next === null;
      if (isLikelyClose) {
        out += ch;
        inString = false;
      } else {
        out += '\\"';
      }
      continue;
    }

    out += ch;
  }

  return out;
}

function nextNonWhitespaceChar(input: string, start: number): string | null {
  for (let i = start; i < input.length; i++) {
    const ch = input[i];
    if (ch !== ' ' && ch !== '\n' && ch !== '\r' && ch !== '\t') return ch;
  }
  return null;
}

function searchExtractedInitInUnknown(value: unknown, depth: number): Record<string, unknown> | null {
  if (depth > 8 || value == null) return null;

  if (typeof value === 'string') {
    const nested = tryExtractJsonObject(value);
    if (!nested) return null;
    const parsed = parseJsonLenient(nested);
    if (parsed === null) return null;
    return searchExtractedInitInUnknown(parsed, depth + 1);
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = searchExtractedInitInUnknown(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  if (typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const hasConfig = 'config' in record || 'projectConfig' in record;
  const hasSystemGoal = 'systemGoalMd' in record || 'systemGoal' in record || 'system_goal_md' in record;
  const hasTechRules = 'techRulesMd' in record || 'techRules' in record || 'tech_rules_md' in record;
  const hasFeatures = 'features' in record || 'featureList' in record || 'feature_list' in record;
  if (hasConfig && hasSystemGoal && hasTechRules && hasFeatures && isLikelyRealExtractedInit(record)) {
    return record;
  }

  for (const nestedValue of Object.values(record)) {
    const found = searchExtractedInitInUnknown(nestedValue, depth + 1);
    if (found) return found;
  }
  return null;
}

function isLikelyRealExtractedInit(record: Record<string, unknown>): boolean {
  const config = (record.config ?? record.projectConfig) as Record<string, unknown> | undefined;
  const features = (record.features ?? record.featureList ?? record.feature_list) as unknown;
  if (!config || !Array.isArray(features)) return false;

  const name = String(config.name || '').trim().toLowerCase();
  const description = String(config.description || '').trim().toLowerCase();
  const techStack = Array.isArray(config.techStack) ? config.techStack : [];

  if (!name || name === 'string') return false;
  if (!description || description === 'string') return false;
  if (techStack.length === 0 || techStack.every((item) => String(item).trim().toLowerCase() === 'string')) {
    return false;
  }

  return features.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const feature = item as Record<string, unknown>;
    const featureName = String(feature.name || '').trim().toLowerCase();
    const featureDescription = String(feature.description || '').trim().toLowerCase();
    return featureName && featureName !== 'string' && featureDescription && featureDescription !== 'string';
  });
}

function readClaudeSessionLog(projectRoot: string, sessionId: string): { path: string; content: string } | null {
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';
  if (!homeDir) return null;

  const projectKey = path.resolve(projectRoot).replace(/[^\w.-]/g, '-');
  const sessionPath = path.join(homeDir, '.claude', 'projects', projectKey, `${sessionId}.jsonl`);
  try {
    if (!fs.existsSync(sessionPath)) return null;
    return { path: sessionPath, content: fs.readFileSync(sessionPath, 'utf8') };
  } catch {
    return null;
  }
}

function writeInitFromCodeAgentDebugLog(
  projectRoot: string,
  input: {
    agent: AgentType;
    result: AgentResult;
    claudeSessionLogPath: string | null;
    claudeSessionLogLength: number;
  },
): { path: string; content: string } {
  const logsDir = path.join(getAutoCodeDir(projectRoot), 'logs');
  ensureDir(logsDir);

  const timestamp = new Date().toISOString();
  const fileName = `init-from-code-agent-${timestamp.replace(/[:.]/g, '-')}.json`;
  const filePath = path.join(logsDir, fileName);
  const content = JSON.stringify(
    {
      timestamp,
      command: 'init --from-code',
      projectRoot,
      agent: input.agent,
      result: {
        success: input.result.success,
        sessionId: input.result.sessionId ?? null,
        durationMs: input.result.duration,
        outputLength: input.result.output?.length ?? 0,
        output: input.result.output ?? null,
      },
      claudeSessionLog: {
        path: input.claudeSessionLogPath,
        length: input.claudeSessionLogLength,
        usedForParsing: Boolean(input.claudeSessionLogPath),
      },
    },
    null,
    2,
  );

  fs.writeFileSync(filePath, content, 'utf8');
  return { path: filePath, content };
}

function restoreInitFromCodeAgentDebugLog(debugLog: { path: string; content: string }): void {
  ensureDir(path.dirname(debugLog.path));
  if (!fs.existsSync(debugLog.path)) {
    fs.writeFileSync(debugLog.path, debugLog.content, 'utf8');
  }
}

function extractJsonObject(output: string): string {
  const trimmed = output.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed;
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  log.error('Agent 输出中未找到 JSON 对象，初始化中止。');
  process.exit(1);
}

function tryExtractJsonObject(output: string): string | null {
  const trimmed = output.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    return trimmed;
  }

  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    return trimmed.slice(objStart, objEnd + 1);
  }

  const arrStart = trimmed.indexOf('[');
  const arrEnd = trimmed.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    return trimmed.slice(arrStart, arrEnd + 1);
  }

  return null;
}

function dedupeStrings(input: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    const v = String(item || '').trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    result.push(v);
  }
  return result;
}

function normalizePriority(priority: string): Feature['priority'] {
  return priority === 'high' || priority === 'low' || priority === 'medium' ? priority : 'medium';
}

function normalizeCurrentStateLabel(state: string): string {
  if (state === 'implemented') return '已实现';
  if (state === 'partial') return '部分实现';
  return '待实现';
}

function normalizeConfidence(confidence: string): 'high' | 'medium' | 'low' {
  return confidence === 'high' || confidence === 'low' || confidence === 'medium' ? confidence : 'medium';
}
