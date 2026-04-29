import type { ProjectConfig, Feature } from '../core/types.js';

/** 第一步 init - CLI 问答后的 AI 对话初始 prompt */
export function buildInitChatPrompt(config: ProjectConfig): string {
  return `我正在初始化一个 AI 编程项目，请帮我完善以下内容。请用中文回复。

## 基本信息
- 项目名称: ${config.name}
- 项目描述: ${config.description}
- 技术栈: ${config.techStack.join(', ')}
- 已确认的编码规则: ${config.rules.join('; ')}

请帮我：
1. 补充和完善系统目标描述（包含核心价值、目标用户、关键指标）
2. 补充技术架构决策（目录结构、分层方案、关键设计模式）
3. 补充更多开发规则和最佳实践
4. 梳理完整的功能列表（每个功能包含：名称、描述、优先级）

请以清晰的 Markdown 格式输出，使用以下结构：
## 系统目标
...
## 技术架构
...
## 开发规则
...
## 功能列表
- [功能名] 描述 (优先级: high/medium/low)
...`;
}

/** 第二步 scaffold - 基础框架开发的初始 prompt */
export function buildScaffoldPrompt(
  systemGoal: string,
  techRules: string,
  features: string,
): string {
  return `请根据以下项目信息完成基础框架的搭建。

## 系统目标
${systemGoal}

## 开发规则
${techRules}

## 功能列表（先搭建框架，后续逐步实现）
${features}

请完成：
1. 初始化项目目录结构
2. 配置开发环境（tsconfig, eslint, prettier 等）
3. 搭建核心基础代码（路由、数据库连接、中间件等）
4. 创建各功能模块的骨架代码
5. 确保项目可以正常启动

注意：不要实现具体功能逻辑，只搭建框架结构和基础设施。`;
}

/** 第三步 plan - 为单个功能制定开发计划的初始 prompt */
export function buildPlanPrompt(
  feature: Feature,
  systemGoal: string,
  techRules: string,
  existingFeatures: Feature[],
): string {
  const otherFeatures = existingFeatures
    .filter((f) => f.id !== feature.id)
    .map((f) => `- ${f.name}: ${f.description}`)
    .join('\n');

  return `请帮我为以下功能制定详细的开发计划。

## 当前功能
- 名称: ${feature.name}
- 描述: ${feature.description}
- 优先级: ${feature.priority}

## 系统目标
${systemGoal}

## 开发规则
${techRules}

## 其他功能（供参考关联关系）
${otherFeatures || '（这是第一个功能）'}

请制定详细的开发计划，包括：
1. 需要修改/新建的文件列表
2. 具体的实现步骤（按执行顺序）
3. 数据模型设计（如需要）
4. API 接口设计（如需要）
5. 测试要点
6. 可能的风险和注意事项

请以 Markdown 格式输出，结构清晰，可以直接作为开发指导文档。`;
}

/** 第四步 run - 执行计划的 prompt */
export function buildExecPrompt(
  feature: Feature,
  planContent: string,
  systemGoal: string,
  techRules: string,
): string {
  return `请严格按照以下开发计划实现该功能。

## 功能
- 名称: ${feature.name}
- 描述: ${feature.description}

## 系统目标
${systemGoal}

## 开发规则
${techRules}

## 开发计划
${planContent}

请按计划逐步实现，确保代码质量和规范。完成后简要说明实现情况。`;
}
