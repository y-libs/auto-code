import chalk from 'chalk';
import Table from 'cli-table3';
import type { ProjectConfig, FeaturesFile, SessionsFile, ExecutionStatus } from '../core/types.js';
import {
  readConfig,
  readFeatures,
  readSessions,
  readStatus,
  getConfigPath,
} from '../core/storage.js';
import { log } from '../utils/logger.js';

export async function statusCommand(projectRoot: string): Promise<void> {
  log.title('项目进度看板');

  const config = readConfig(projectRoot);
  const features = readFeatures(projectRoot);
  const sessions = readSessions(projectRoot);
  const status = readStatus(projectRoot);

  if (!config) {
    log.error('项目尚未初始化。请运行 auto-code init');
    process.exit(1);
  }

  // ── 项目信息 ──
  const infoTable = new Table({
    head: ['项目', 'Agent', '技术栈', '创建时间'],
    style: { head: ['cyan'] },
  });
  infoTable.push([
    chalk.bold(config.name),
    config.agent === 'claude' ? 'Claude Code' : 'Codex',
    config.techStack.slice(0, 3).join(', '),
    new Date(config.createdAt).toLocaleDateString('zh-CN'),
  ]);
  console.log(infoTable.toString());

  // ── 工作流状态 ──
  if (status) {
    const phases = ['init', 'scaffold', 'plan', 'exec', 'idle'];
    const phaseNames: Record<string, string> = {
      init: '初始化',
      scaffold: '框架搭建',
      plan: '计划制定',
      exec: '执行中',
      idle: '空闲',
    };
    const currentPhase = status.phase || 'init';
    const phaseIndex = phases.indexOf(currentPhase);

    const phaseStr = phases
      .map((p, i) => {
        const name = phaseNames[p];
        if (i < phaseIndex) return chalk.green(`[${name}]`);
        if (i === phaseIndex) return chalk.bold.cyan(`▶ ${name}`);
        return chalk.dim(`○ ${name}`);
      })
      .join(' → ');

    console.log(chalk.bold('\n工作流进度:'));
    console.log(`  ${phaseStr}`);
  }

  // ── 功能列表 ──
  if (features && features.features.length > 0) {
    const statusIcons: Record<string, string> = {
      pending: chalk.dim('○'),
      planned: chalk.blue('△'),
      in_progress: chalk.yellow('◐'),
      completed: chalk.green('●'),
      failed: chalk.red('✗'),
    };

    const featureTable = new Table({
      head: ['ID', '功能', '优先级', '状态', '计划文件', '会话'],
      style: { head: ['cyan'] },
      colWidths: [4, 25, 8, 10, 30, 12],
      wordWrap: true,
    });

    for (const f of features.features) {
      featureTable.push([
        f.id,
        f.name,
        f.priority,
        `${statusIcons[f.status] || '?'} ${f.status}`,
        f.planFile ? f.planFile.split('/').pop() : '-',
        f.execSessionId ? f.execSessionId.substring(0, 8) + '...' : '-',
      ]);
    }

    console.log(chalk.bold('\n功能列表:'));
    console.log(featureTable.toString());

    // 统计
    const counts = {
      completed: features.features.filter((f) => f.status === 'completed').length,
      planned: features.features.filter((f) => f.status === 'planned').length,
      pending: features.features.filter((f) => f.status === 'pending').length,
      failed: features.features.filter((f) => f.status === 'failed').length,
    };

    console.log(
      `  总计 ${features.features.length} | ` +
        `${chalk.green(`${counts.completed} 完成`)} | ` +
        `${chalk.blue(`${counts.planned} 已计划`)} | ` +
        `${chalk.dim(`${counts.pending} 待计划`)} | ` +
        `${counts.failed > 0 ? chalk.red(`${counts.failed} 失败`) : ''}`,
    );
  }

  // ── 会话记录 ──
  if (sessions && sessions.sessions.length > 0) {
    const sessionTable = new Table({
      head: ['会话 ID', '类型', '功能', 'Agent', '时间'],
      style: { head: ['cyan'] },
      colWidths: [18, 10, 20, 10, 20],
    });

    for (const s of sessions.sessions) {
      sessionTable.push([
        s.id.length > 18 ? s.id.substring(0, 15) + '...' : s.id,
        s.type,
        s.featureName || '-',
        s.agent,
        new Date(s.createdAt).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
      ]);
    }

    console.log(chalk.bold('\n会话记录:'));
    console.log(sessionTable.toString());
  }

  console.log();
  log.dim(`配置文件: ${getConfigPath(projectRoot)}`);
}
