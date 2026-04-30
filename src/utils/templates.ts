import type { ProjectConfig, Feature } from '../core/types.js';

const INTERACTIVE_CLARIFICATION_RULE = `## 交互确认规则
如果需求、边界、技术选择、数据结构、接口契约或验收标准存在不明确之处，必须先提出具体问题，让用户决策后再继续。不要自行假设关键需求。`;

/** 第一步 init - CLI 问答后的 AI 对话初始 prompt */
export function buildInitChatPrompt(config: ProjectConfig): string {
  return `我正在初始化一个 AI 编程项目，请帮我完善以下内容。请用中文回复。

${INTERACTIVE_CLARIFICATION_RULE}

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

重要：基础框架搭建必须先使用 Plan 模式。请先阅读上下文和当前仓库，输出框架搭建计划，等待我确认后再进行文件创建或修改。

${INTERACTIVE_CLARIFICATION_RULE}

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

  return `请帮我为以下功能制定详细的开发计划，不要写代码。

${INTERACTIVE_CLARIFICATION_RULE}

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

/** init --from-code: 从现有代码仓库提取初始化信息 */
export function buildInitFromCodePrompt(): string {
  return `你是一个项目初始化分析助手。请直接在当前工作目录中自主查看代码与文档，提取项目初始化信息。

执行方式：
1. 你可以主动读取仓库文件，不需要我先提供摘要。
2. 先从 README、docs、src/app/lib、配置文件（package.json/requirements.txt/pyproject.toml/go.mod 等）入手，再补充关键源码证据。
3. 证据不足时请标注低置信度，不要编造。

要求：
1. 只能输出 JSON，不要输出任何额外说明、Markdown 或代码块标记。
2. JSON 必须严格符合以下结构与字段名：
{
  "config": {
    "name": "string",
    "description": "string",
    "techStack": ["string"],
    "rules": ["string"]
  },
  "projectSummary": {
    "existingFeatures": [
      {
        "name": "string",
        "summary": "string",
        "evidence": ["path/to/file"]
      }
    ]
  },
  "systemGoalMd": "string (markdown)",
  "techRulesMd": "string (markdown)",
  "features": [
    {
      "name": "string",
      "description": "string",
      "priority": "high|medium|low",
      "currentState": "implemented|partial|planned",
      "confidence": "high|medium|low",
      "evidence": ["path/to/file"]
    }
  ]
}
3. projectSummary.existingFeatures 至少返回 3 项（若仓库信息不足可少于 3 项，但不能编造），用于总结“当前已有功能”。
4. features 至少返回 1 项，且必须是用户可感知功能，不要返回技术任务（如“配置 ESLint”）。
5. features 需同时覆盖：
   - 已有功能：仓库里明显已经实现或部分实现的用户功能
   - 待完善功能：从产品目标或文档可推断但尚不完整的用户功能
6. 每个 feature 的 description 只写“用户价值”；实现状态放在 currentState。
7. 每个 feature 必须提供 1-3 个 evidence 路径，且必须是仓库内真实存在的相对路径。
8. features 需要去重：同一用户目标只保留一项，不要按技术分层拆成多项。
9. 每个 feature 必须提供 confidence；推断性强的功能标 low。
10. feature 总数控制在 8-20 项，按 priority 从高到低排序。
11. description、systemGoalMd、techRulesMd 都使用中文。
12. techStack 与 rules 尽量来自仓库证据，不要臆造；rules 必须是可执行、可检查的开发规则（避免空泛表述）。
`;
}
