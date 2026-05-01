import chalk from 'chalk';
import inquirer from 'inquirer';
import type { Feature, SessionRecord, FeaturesFile } from '../core/types.js';
import {
  readConfig,
  readFeatures,
  writeFeatures,
  readMd,
  writeMd,
  addSession,
  getSystemGoalPath,
  getTechRulesPath,
  getPlanPath,
} from '../core/storage.js';
import { buildPlanPrompt } from '../utils/templates.js';
import { createAgentRunner } from '../agent/factory.js';
import { extractPlanFromSession } from '../agent/plan-extractor.js';
import { log } from '../utils/logger.js';

export async function planCommand(projectRoot: string, startFrom?: number): Promise<void> {
  log.title('制定开发计划');

  const config = readConfig(projectRoot);
  if (!config) {
    log.error('项目尚未初始化，请先运行 auto-code init');
    process.exit(1);
  }

  const featuresFile = readFeatures(projectRoot);
  if (!featuresFile || featuresFile.features.length === 0) {
    log.error('功能列表为空');
    process.exit(1);
  }

  const systemGoal = readMd(getSystemGoalPath(projectRoot)) || '';
  const techRules = readMd(getTechRulesPath(projectRoot)) || '';

  // 过滤需要制定计划的功能
  const startIndex = startFrom || findNextPendingIndex(featuresFile);
  const pendingFeatures = featuresFile.features.filter(
    (f) => f.status === 'pending' && f.id >= (startIndex || 1),
  );

  if (pendingFeatures.length === 0) {
    log.info('所有功能已有开发计划。');
    return;
  }

  log.info(`共 ${pendingFeatures.length} 个功能需要制定计划\n`);

  const runner = createAgentRunner(config.agent);

  for (let i = 0; i < pendingFeatures.length; i++) {
    const feature = pendingFeatures[i];
    const globalIndex = featuresFile.features.indexOf(feature) + 1;

    log.step(
      `功能 ${globalIndex}/${featuresFile.features.length}`,
      chalk.bold(feature.name),
    );
    log.dim(`  描述: ${feature.description}`);
    log.dim(`  优先级: ${feature.priority}\n`);

    const prompt = buildPlanPrompt(feature, systemGoal, techRules, featuresFile.features);

    log.phase('启动会话', '请在 Agent 中讨论并确认开发计划');
    log.dim('讨论完成后退出会话，系统将引导你保存计划。\n');

    const { proceed } = await inquirer.prompt<{ proceed: boolean }>({
      type: 'confirm',
      name: 'proceed',
      message: `启动 ${feature.name} 的计划制定会话？`,
      default: true,
    });

    if (!proceed) {
      const { action } = await inquirer.prompt<{ action: string }>({
        type: 'list',
        name: 'action',
        message: '跳过此功能？',
        choices: [
          { name: '跳过此功能，继续下一个', value: 'skip' },
          { name: '跳过剩余所有功能', value: 'skip_all' },
          { name: '取消', value: 'cancel' },
        ],
      });

      if (action === 'cancel') break;
      if (action === 'skip_all') {
        log.info('已跳过剩余功能。');
        break;
      }
      continue;
    }

    const result = await runner.run({
      projectRoot,
      prompt,
      interactive: true,
    });

    // 保存会话 ID
    if (result.sessionId) {
      const session: SessionRecord = {
        id: result.sessionId,
        type: 'plan',
        featureId: feature.id,
        featureName: feature.name,
        agent: config.agent,
        createdAt: new Date().toISOString(),
      };
      addSession(projectRoot, session);
    }

    // 保存开发计划
    log.blank();
    log.phase('提取计划', '正在从 Agent 会话日志中整理最终开发计划');

    let extractedPlan: string | null = null;
    if (result.sessionId) {
      const extraction = await extractPlanFromSession({
        agent: config.agent,
        projectRoot,
        sessionId: result.sessionId,
      });
      log.dim(`  提取日志: ${extraction.debugLogPath}`);
      if (extraction.plan?.found && extraction.plan.planMarkdown.trim()) {
        extractedPlan = extraction.plan.planMarkdown.trim();
        log.success(`已提取开发计划（置信度: ${extraction.plan.confidence}）`);
        log.dim(`  ${extraction.plan.reason}`);
      } else if (extraction.plan) {
        log.warn(`未识别到最终开发计划: ${extraction.plan.reason}`);
      } else {
        log.warn(`未能从会话日志中提取开发计划: ${extraction.error || '未知原因'}`);
      }
    } else {
      log.warn('未获取到 Agent 会话 ID，无法自动读取会话日志');
    }

    log.blank();
    log.phase('保存计划', '');

    let savePlan = Boolean(extractedPlan);
    if (extractedPlan) {
      const answer = await inquirer.prompt<{ savePlan: boolean }>({
        type: 'confirm',
        name: 'savePlan',
        message: '保存自动提取的开发计划？',
        default: true,
      });
      savePlan = answer.savePlan;
    } else {
      const answer = await inquirer.prompt<{ savePlan: boolean }>({
        type: 'confirm',
        name: 'savePlan',
        message: '自动提取失败，是否手动编辑并保存 Markdown 文件？',
        default: true,
      });
      savePlan = answer.savePlan;
    }

    if (savePlan) {
      let planContent = extractedPlan;
      if (!planContent) {
        const answer = await inquirer.prompt<{ planContent: string }>({
          type: 'editor',
          name: 'planContent',
          message: `编辑 ${feature.name} 的开发计划:`,
          default: buildPlanTemplate(feature),
        });
        planContent = answer.planContent;
      }

      const planPath = getPlanPath(projectRoot, feature.id);
      writeMd(planPath, planContent);

      // 更新功能状态
      feature.status = 'planned';
      feature.planFile = planPath;
      if (result.sessionId) feature.sessionId = result.sessionId;
      writeFeatures(projectRoot, featuresFile);

      log.success(`计划已保存: ${planPath}`);
      if (result.sessionId) {
        log.success(`会话 ID: ${chalk.bold(result.sessionId)}`);
      }
    }

    log.blank();

    // 如果不是最后一个，询问是否继续
    if (i < pendingFeatures.length - 1) {
      const { cont } = await inquirer.prompt<{ cont: boolean }>({
        type: 'confirm',
        name: 'cont',
        message: '继续下一个功能的计划制定？',
        default: true,
      });
      if (!cont) {
        log.info('已暂停。可随时运行 auto-code plan 继续。');
        break;
      }
    }
  }

  // 汇总
  const planned = featuresFile.features.filter((f) => f.status === 'planned').length;
  const total = featuresFile.features.length;
  log.blank();
  log.title('计划制定进度');
  log.success(`${planned}/${total} 个功能已有开发计划`);
  if (planned < total) {
    log.dim(`运行 auto-code plan 继续制定剩余 ${total - planned} 个功能的计划`);
  } else {
    log.info('所有功能计划已就绪，下一步:');
    log.dim('  auto-code run  — 自动执行所有计划');
  }
}

function findNextPendingIndex(featuresFile: FeaturesFile): number {
  const pending = featuresFile.features.find((f) => f.status === 'pending');
  return pending?.id || 1;
}

function buildPlanTemplate(feature: Feature): string {
  return `# 开发计划: ${feature.name}

## 功能描述
${feature.description}

## 优先级
${feature.priority}

## 实现步骤

## 文件清单

## 数据模型

## API 设计

## 测试要点

## 风险与注意事项
`;
}
