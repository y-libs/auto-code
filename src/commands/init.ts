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
} from '../core/storage.js';
import { buildInitChatPrompt } from '../utils/templates.js';
import { createAgentRunner } from '../agent/factory.js';
import { log } from '../utils/logger.js';

const COMMON_RULES = [
  'TypeScript strict mode',
  'ESLint + Prettier 代码规范',
  'RESTful API 设计',
  'Prisma ORM',
  'Jest 单元测试',
  'Docker 容器化',
  'CI/CD 自动化',
];

export async function initCommand(projectRoot: string): Promise<void> {
  log.title('AI 编程项目初始化');

  // ── Phase 1: CLI 结构化问答 ──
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

  // ── Phase 2: AI 对话深入讨论 ──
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

  // ── Phase 3: 结构化输出 ──
  log.blank();
  log.phase('Phase 3', '整理项目信息\n');

  const techStackStr = techStack.join(', ');
  const rulesStr = allRules.map((r: string) => `- ${r}`).join('\n');

  // 系统目标
  const { systemGoal } = await inquirer.prompt<{ systemGoal: string }>({
    type: 'editor',
    name: 'systemGoal',
    message: '编辑系统目标（Markdown 格式）:',
    default: `# 系统目标\n\n## 核心价值\n${description}\n\n## 目标用户\n\n## 关键指标\n`,
  });

  // 技术规则
  const { techRules } = await inquirer.prompt<{ techRules: string }>({
    type: 'editor',
    name: 'techRules',
    message: '编辑开发规则（Markdown 格式）:',
    default: `# 开发规则\n\n## 技术栈\n${techStackStr}\n\n## 编码规范\n${rulesStr}\n\n## 架构规则\n`,
  });

  // 功能列表
  const { featuresRaw } = await inquirer.prompt<{ featuresRaw: string }>({
    type: 'editor',
    name: 'featuresRaw',
    message: '编辑功能列表（每行一个功能，格式: 名称 | 描述 | 优先级）:',
    default: '用户认证 | 用户注册、登录、权限管理 | high\n数据管理 | CRUD 基础数据管理 | high\n系统设置 | 系统参数配置 | medium',
  });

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

  if (featureList.length === 0) {
    log.error('至少需要一个功能，请重新运行。');
    process.exit(1);
  }

  // ── Phase 4: 保存文件 ──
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

  // ── 汇总 ──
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
}
