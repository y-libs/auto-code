#!/usr/bin/env node

import { Command } from 'commander';
import { initCommand } from './commands/init.js';
import { scaffoldCommand } from './commands/scaffold.js';
import { planCommand } from './commands/plan.js';
import { runCommand } from './commands/run.js';
import { statusCommand } from './commands/status.js';
import { resumeCommand } from './commands/resume.js';

const program = new Command();

program
  .name('auto-code')
  .description('AI编程工作流管理工具 — 支持 Claude Code 和 Codex')
  .version('0.1.0');

program
  .command('init')
  .description('初始化项目：交互式生成系统目标、框架、规则和功能列表')
  .option('-c, --from-code', '从现有代码与文档自动提取初始化配置')
  .action(async (opts: { fromCode?: boolean }) => {
    const projectRoot = process.cwd();
    await initCommand(projectRoot, { fromCode: !!opts.fromCode });
  });

program
  .command('scaffold')
  .description('搭建基础框架（自动生成提示词，人工接管会话）')
  .action(async () => {
    const projectRoot = process.cwd();
    await scaffoldCommand(projectRoot);
  });

program
  .command('plan')
  .description('逐功能制定开发计划（自动生成提示词，人工交互）')
  .option('-s, --start <n>', '从第几个功能开始', parseInt)
  .action(async (opts) => {
    const projectRoot = process.cwd();
    await planCommand(projectRoot, opts.start);
  });

program
  .command('run')
  .description('按计划自动执行功能开发（全自动串行）')
  .action(async () => {
    const projectRoot = process.cwd();
    await runCommand(projectRoot);
  });

program
  .command('status')
  .description('查看项目进度和会话记录')
  .action(async () => {
    const projectRoot = process.cwd();
    await statusCommand(projectRoot);
  });

program
  .command('resume [sessionId]')
  .description('恢复 Agent 会话继续开发')
  .action(async (sessionId: string | undefined) => {
    const projectRoot = process.cwd();
    await resumeCommand(projectRoot, sessionId);
  });

program.parse();
