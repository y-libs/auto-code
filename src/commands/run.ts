import chalk from 'chalk';
import inquirer from 'inquirer';
import type { Feature, SessionRecord, FeaturesFile } from '../core/types.js';
import {
  readConfig,
  readFeatures,
  writeFeatures,
  readMd,
  readStatus,
  writeStatus,
  addSession,
  getSystemGoalPath,
  getTechRulesPath,
  getPlanPath,
} from '../core/storage.js';
import { buildExecPrompt } from '../utils/templates.js';
import { createAgentRunner } from '../agent/factory.js';
import { log } from '../utils/logger.js';
import { gitCommit } from '../utils/git.js';

export async function runCommand(projectRoot: string): Promise<void> {
  log.title('自动执行开发计划');

  const config = readConfig(projectRoot);
  if (!config) {
    log.error('项目尚未初始化，请先运行 auto-code init');
    process.exit(1);
  }

  const featuresFile = readFeatures(projectRoot);
  if (!featuresFile) {
    log.error('功能列表不存在');
    process.exit(1);
  }

  const systemGoal = readMd(getSystemGoalPath(projectRoot)) || '';
  const techRules = readMd(getTechRulesPath(projectRoot)) || '';

  // 只执行已制定计划的功能
  const plannedFeatures = featuresFile.features.filter(
    (f) => f.status === 'planned' || f.status === 'failed',
  );

  if (plannedFeatures.length === 0) {
    log.info('没有可执行的计划。请先运行 auto-code plan 制定开发计划。');
    return;
  }

  log.info(`共 ${plannedFeatures.length} 个功能的计划待执行\n`);

  const { confirm } = await inquirer.prompt<{ confirm: boolean }>({
    type: 'confirm',
    name: 'confirm',
    message: '确认开始自动执行？系统将按顺序逐个执行，无需人工干预。',
    default: true,
  });

  if (!confirm) {
    log.dim('已取消。');
    return;
  }

  const runner = createAgentRunner(config.agent);
  const totalStart = Date.now();
  let completedCount = 0;
  let failedCount = 0;

  // 更新执行状态
  const status = readStatus(projectRoot) || {
    currentFeature: 0,
    totalFeatures: featuresFile.features.length,
    phase: 'exec' as const,
  };
  status.phase = 'exec';
  status.startedAt = new Date().toISOString();
  writeStatus(projectRoot, status);

  for (const feature of plannedFeatures) {
    const globalIndex = featuresFile.features.indexOf(feature) + 1;

    log.blank();
    log.step(
      `执行 ${globalIndex}/${featuresFile.features.length}`,
      chalk.bold(feature.name),
    );
    log.dim(`  描述: ${feature.description}`);
    log.dim(`  计划: ${feature.planFile || '未找到'}`);

    // 读取计划内容
    const planContent = readMd(feature.planFile || '') || '';
    if (!planContent) {
      log.error(`计划文件不存在: ${feature.planFile}，跳过`);
      feature.status = 'failed';
      failedCount++;
      writeFeatures(projectRoot, featuresFile);
      continue;
    }

    const prompt = buildExecPrompt(feature, planContent, systemGoal, techRules);

    // 更新状态为执行中
    feature.status = 'in_progress';
    feature.startedAt = new Date().toISOString();
    writeFeatures(projectRoot, featuresFile);
    status.currentFeature = globalIndex;
    writeStatus(projectRoot, status);

    // 执行
    log.blank();
    const startTime = Date.now();
    const result = await runner.run({
      projectRoot,
      prompt,
      interactive: false,
      ...(config.agent === 'claude' ? { permissionMode: 'dontAsk' as const } : {}),
    });

    const duration = Date.now() - startTime;

    if (result.success) {
      feature.status = 'completed';
      feature.execSessionId = result.sessionId;
      feature.completedAt = new Date().toISOString();
      completedCount++;

      log.blank();
      log.success(
        `${feature.name} 完成 (耗时 ${formatDuration(duration)})`,
      );
      if (result.sessionId) {
        log.success(`会话 ID: ${chalk.bold(result.sessionId)}`);
        log.dim(`  auto-code resume ${result.sessionId}`);
      }

      // 自动 git commit
      const commitMsg = `feat: ${feature.name}\n\n${feature.description}`;
      const committed = gitCommit({
        projectRoot,
        message: commitMsg,
      });
      if (committed) {
        log.success('已自动提交代码');
      }

      // 记录执行会话
      if (result.sessionId) {
        const session: SessionRecord = {
          id: result.sessionId,
          type: 'exec',
          featureId: feature.id,
          featureName: feature.name,
          agent: config.agent,
          createdAt: new Date().toISOString(),
        };
        addSession(projectRoot, session);
      }
    } else {
      feature.status = 'failed';
      failedCount++;

      log.blank();
      log.error(`${feature.name} 执行失败 (耗时 ${formatDuration(duration)})`);
      if (result.output) {
        log.dim(result.output.substring(0, 500));
      }
    }

    writeFeatures(projectRoot, featuresFile);
  }

  // 汇总
  const totalDuration = Date.now() - totalStart;
  status.phase = 'idle';
  status.completedAt = new Date().toISOString();
  writeStatus(projectRoot, status);

  log.blank();
  log.title('执行完成');
  log.success(
    `总计: ${plannedFeatures.length} | 完成: ${completedCount} | 失败: ${failedCount} | 总耗时: ${formatDuration(totalDuration)}`,
  );

  if (completedCount > 0) {
    log.info('查看会话记录:');
    log.dim('  auto-code status');
  }

  if (failedCount > 0) {
    log.warn('失败的功能可以:');
    log.dim('  auto-code plan   — 重新制定计划');
    log.dim('  auto-code resume <id> — 进入会话手动修复');
  }
}

function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}
