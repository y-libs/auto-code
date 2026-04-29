import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type {
  ProjectConfig,
  FeaturesFile,
  SessionsFile,
  ExecutionStatus,
} from './types.js';

const AUTO_CODE_DIR = '.auto-code';
const PLANS_DIR = 'plans';

export function getAutoCodeDir(projectRoot: string): string {
  return path.resolve(projectRoot, AUTO_CODE_DIR);
}

export function getPlansDir(projectRoot: string): string {
  return path.resolve(getAutoCodeDir(projectRoot), PLANS_DIR);
}

export function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function fileExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

// --- YAML 读写 ---

export function readYaml<T>(filePath: string): T | null {
  if (!fileExists(filePath)) return null;
  const content = fs.readFileSync(filePath, 'utf-8');
  return parseYaml(content) as T;
}

export function writeYaml(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const content = stringifyYaml(data, { lineWidth: 120, sortMapEntries: true });
  fs.writeFileSync(filePath, content, 'utf-8');
}

// --- Markdown 读写 ---

export function readMd(filePath: string): string | null {
  if (!fileExists(filePath)) return null;
  return fs.readFileSync(filePath, 'utf-8');
}

export function writeMd(filePath: string, content: string): void {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf-8');
}

// --- 项目文件访问 ---

export function getConfigPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'config.yaml');
}

export function getFeaturesPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'features.yaml');
}

export function getSessionsPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'sessions.yaml');
}

export function getStatusPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'status.yaml');
}

export function getSystemGoalPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'system-goal.md');
}

export function getTechRulesPath(projectRoot: string): string {
  return path.join(getAutoCodeDir(projectRoot), 'tech-rules.md');
}

export function getPlanPath(projectRoot: string, featureId: number): string {
  const id = String(featureId).padStart(2, '0');
  return path.join(getPlansDir(projectRoot), `${id}-plan.md`);
}

// --- CRUD ---

export function readConfig(projectRoot: string): ProjectConfig | null {
  return readYaml<ProjectConfig>(getConfigPath(projectRoot));
}

export function writeConfig(projectRoot: string, config: ProjectConfig): void {
  writeYaml(getConfigPath(projectRoot), config);
}

export function readFeatures(projectRoot: string): FeaturesFile | null {
  return readYaml<FeaturesFile>(getFeaturesPath(projectRoot));
}

export function writeFeatures(projectRoot: string, data: FeaturesFile): void {
  writeYaml(getFeaturesPath(projectRoot), data);
}

export function readSessions(projectRoot: string): SessionsFile | null {
  return readYaml<SessionsFile>(getSessionsPath(projectRoot));
}

export function writeSessions(projectRoot: string, data: SessionsFile): void {
  writeYaml(getSessionsPath(projectRoot), data);
}

export function readStatus(projectRoot: string): ExecutionStatus | null {
  return readYaml<ExecutionStatus>(getStatusPath(projectRoot));
}

export function writeStatus(projectRoot: string, status: ExecutionStatus): void {
  writeYaml(getStatusPath(projectRoot), status);
}

export function addSession(projectRoot: string, session: SessionsFile['sessions'][0]): void {
  const file = readSessions(projectRoot) || { sessions: [] };
  file.sessions.push(session);
  writeSessions(projectRoot, file);
}
