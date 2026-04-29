import chalk from 'chalk';

export const log = {
  info: (msg: string) => console.log(chalk.blue('ℹ'), msg),
  success: (msg: string) => console.log(chalk.green('✓'), msg),
  warn: (msg: string) => console.log(chalk.yellow('⚠'), msg),
  error: (msg: string) => console.log(chalk.red('✗'), msg),
  step: (step: string, msg: string) =>
    console.log(chalk.cyan(`━━━ ${step} ━━━`), msg),
  title: (msg: string) =>
    console.log(chalk.bold.cyan(`\n  ${msg}\n`)),
  phase: (phase: string, detail: string) =>
    console.log(chalk.magenta(`▶`), chalk.bold(phase), detail),
  dim: (msg: string) => console.log(chalk.dim(msg)),
  blank: () => console.log(),
};
