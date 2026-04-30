import chalk from 'chalk';
import inquirer from 'inquirer';
import type { ProjectConfig, SessionRecord } from '../core/types.js';
import {
  readConfig,
  readFeatures,
  readMd,
  writeStatus,
  addSession,
  getSystemGoalPath,
  getTechRulesPath,
} from '../core/storage.js';
import { buildScaffoldPrompt } from '../utils/templates.js';
import { createAgentRunner } from '../agent/factory.js';
import { log } from '../utils/logger.js';

export async function scaffoldCommand(projectRoot: string): Promise<void> {
  log.title('基础框架开发');

  // 验证项目已初始化
  const config = readConfig(projectRoot);
  if (!config) {
    log.error('项目尚未初始化，请先运行 auto-code init');
    process.exit(1);
  }

  const features = readFeatures(projectRoot);
  if (!features || features.features.length === 0) {
    log.error('功能列表为空，请先运行 auto-code init');
    process.exit(1);
  }

  const systemGoal = readMd(getSystemGoalPath(projectRoot)) || '';
  const techRules = readMd(getTechRulesPath(projectRoot)) || '';

  const featuresSummary = features.features
    .map((f) => `- [${f.priority}] ${f.name}: ${f.description}`)
    .join('\n');

  const prompt = buildScaffoldPrompt(systemGoal, techRules, featuresSummary);

  log.blank();
  log.phase('自动生成', `初始 prompt（${config.agent === 'claude' ? 'Claude Code' : 'Codex'}）\n`);
  log.dim(prompt.substring(0, 300) + '...\n');

  log.phase('启动会话', '请在 Agent 的 Plan 模式中先确认方案，再完成基础框架搭建');
  log.dim('完成后退出 Agent 会话，系统将自动保存会话 ID。\n');

  const { proceed } = await inquirer.prompt<{ proceed: boolean }>({
    type: 'confirm',
    name: 'proceed',
    message: '启动 Agent 会话？',
    default: true,
  });

  if (!proceed) {
    log.dim('已取消。');
    return;
  }

  const runner = createAgentRunner(config.agent);
  const startTime = Date.now();

  const result = await runner.run({
    projectRoot,
    prompt,
    interactive: true,
    permissionMode: 'plan',
  });

  const duration = Date.now() - startTime;

  // 更新状态
  writeStatus(projectRoot, {
    currentFeature: 0,
    totalFeatures: features.features.length,
    phase: 'scaffold',
  });

  // 记录会话
  if (result.sessionId) {
    const session: SessionRecord = {
      id: result.sessionId,
      type: 'scaffold',
      agent: config.agent,
      createdAt: new Date().toISOString(),
    };
    addSession(projectRoot, session);

    log.blank();
    log.success(`会话 ID: ${chalk.bold(result.sessionId)}`);
    log.dim('可使用以下命令恢复该会话:');
    log.dim(`  auto-code resume ${result.sessionId}`);
  }

  log.blank();
  log.success(`基础框架开发完成 (耗时 ${formatDuration(duration)})`);
  log.info('下一步:');
  log.dim('  auto-code plan  — 逐功能制定开发计划');
}

function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}
