/** Agent 类型 */
export type AgentType = 'claude' | 'codex';

/** 项目配置 */
export interface ProjectConfig {
  name: string;
  description: string;
  techStack: string[];
  agent: AgentType;
  rules: string[];
  createdAt: string;
  updatedAt: string;
}

/** 功能条目 */
export interface Feature {
  id: number;
  name: string;
  description: string;
  priority: 'high' | 'medium' | 'low';
  status: 'pending' | 'planned' | 'in_progress' | 'completed' | 'failed';
  planFile?: string;
  sessionId?: string;
  execSessionId?: string;
  startedAt?: string;
  completedAt?: string;
}

/** 功能列表文件结构 */
export interface FeaturesFile {
  features: Feature[];
}

/** 会话记录 */
export interface SessionRecord {
  id: string;
  type: 'init' | 'scaffold' | 'plan' | 'exec';
  featureId?: number;
  featureName?: string;
  agent: AgentType;
  createdAt: string;
  resumedAt?: string;
}

/** 会话记录文件结构 */
export interface SessionsFile {
  sessions: SessionRecord[];
}

/** 执行状态 */
export interface ExecutionStatus {
  currentFeature: number;
  totalFeatures: number;
  phase: 'idle' | 'init' | 'scaffold' | 'plan' | 'exec';
  startedAt?: string;
  completedAt?: string;
}
