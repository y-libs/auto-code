import { execSync } from 'node:child_process';
import path from 'node:path';
import { log } from './logger.js';

export interface GitCommitOptions {
  projectRoot: string;
  message: string;
  /** Files to stage. If empty, stages all changes. */
  files?: string[];
}

export function gitHasChanges(projectRoot: string): boolean {
  try {
    const output = execSync('git status --porcelain', {
      cwd: projectRoot,
      encoding: 'utf-8',
      timeout: 10_000,
    });
    return output.trim().length > 0;
  } catch {
    return false;
  }
}

export function gitCommit(options: GitCommitOptions): boolean {
  const { projectRoot, message, files } = options;

  try {
    // Stage files
    if (files && files.length > 0) {
      execSync(`git add ${files.map((f) => `"${f}"`).join(' ')}`, {
        cwd: projectRoot,
        timeout: 30_000,
      });
    } else {
      execSync('git add -A', {
        cwd: projectRoot,
        timeout: 30_000,
      });
    }

    // Check if there's anything to commit
    if (!gitHasChanges(projectRoot)) {
      log.dim('  无变更需要提交');
      return false;
    }

    // Commit
    execSync(`git commit -m ${JSON.stringify(message)}`, {
      cwd: projectRoot,
      timeout: 30_000,
    });

    return true;
  } catch (err) {
    log.error(`  git 提交失败: ${(err as Error).message}`);
    return false;
  }
}
