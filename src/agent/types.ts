import type { AgentType } from '../core/types.js';

export interface AgentOptions {
  type: AgentType;
  projectRoot: string;
  prompt: string;
  /** 交互模式：用户在终端直接与 Agent 对话 */
  interactive: boolean;
  /** 非交互模式下是否尽量授予 Agent 完整权限 */
  fullAccess?: boolean;
  /** 已有会话 ID，用于恢复 */
  resumeSessionId?: string;
}

export interface AgentResult {
  success: boolean;
  sessionId?: string;
  output?: string;
  duration: number; // ms
}
