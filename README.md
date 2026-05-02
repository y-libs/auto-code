# auto-code

AI 编程工作流管理工具，支持 Claude Code 和 Codex，将 AI 辅助编程组织为结构化的四步流程。

## 工作流

```
init → scaffold → plan → run
```

| 阶段 | 命令 | 交互方式 |
|------|------|---------|
| 1. 项目初始化 | `auto-code init` | CLI 问答 + AI 对话，生成系统目标、开发规则和功能列表 |
| 2. 基础框架搭建 | `auto-code scaffold` | 系统自动生成 prompt，用户在 Agent 会话中接管 |
| 3. 制定开发计划 | `auto-code plan` | 逐功能自动生成 prompt，用户与 Agent 交互细化计划 |
| 4. 自动执行计划 | `auto-code run` | 全自动串行执行，记录会话 ID，执行后可恢复 |

## 安装

```bash
git clone <repo-url>
cd auto-code
npm install
npm run build
npm link
```

## 使用

### 第一步：初始化项目

```bash
cd your-project
auto-code init
auto-code init --from-code
```

通过交互式问答收集项目信息（名称、描述、技术栈、编码规则等），可选择启动 AI 对话深入讨论细节，最后编辑整理为结构化文件。

`--from-code` 模式会扫描当前仓库（默认包含源码、配置、脚本和文档），调用已选 Agent 自动提取初始化信息并生成 `.auto-code`。命令会在以下两个阶段确认：

- 若 `.auto-code` 已存在，先确认是否覆盖
- 写入前展示提取结果摘要（项目名、技术栈、规则数、功能数）并再次确认

默认扫描会跳过 `.git/`、`node_modules/`、`dist/`、`build/`、`.auto-code/`、二进制文件和超大文件，以控制性能与上下文长度。

生成的文件位于 `.auto-code/` 目录：

```
.auto-code/
├── config.yaml       # 项目配置（名称、技术栈、Agent 选择等）
├── system-goal.md    # 系统目标
├── tech-rules.md     # 开发规则
├── features.yaml     # 功能列表及状态
├── sessions.yaml     # 所有 Agent 会话记录
├── status.yaml       # 工作流执行状态
└── plans/            # 各功能的开发计划
    ├── 01-plan.md
    ├── 02-plan.md
    └── ...
```

### 第二步：搭建基础框架

```bash
auto-code scaffold
```

系统自动生成包含项目上下文的初始 prompt，启动 Claude Code 或 Codex 会话。基础框架搭建阶段会先使用 Plan 模式确认方案：Claude Code 通过 `--permission-mode plan` 启动；Codex 当前无等价 CLI 参数，系统会在 prompt 中要求先规划并等待确认。用户在会话中与 Agent 交互完成基础框架搭建，退出后系统保存会话 ID。

### 第三步：制定开发计划

```bash
auto-code plan              # 从第一个未计划的功能开始
auto-code plan --start 3    # 从第 3 个功能开始
```

逐个功能制定开发计划。每个功能系统自动生成初始 prompt（包含系统目标、开发规则、其他功能列表等上下文），用户在 Agent 会话中与 Agent 交互讨论实现方案，确认后保存为 Markdown 计划文件。

可随时中断，下次运行 `auto-code plan` 自动从上次断点继续。

### 第四步：自动执行

```bash
auto-code run
```

系统按顺序自动执行所有已制定计划的功能，每个功能启动独立的 Agent 会话。执行完成后记录会话 ID，可通过 `auto-code resume` 恢复任意会话继续优化。
当选择 Claude 作为 Agent 时，`run` 阶段默认使用 `--permission-mode dontAsk`，避免自动执行时因写入权限确认而中断。

### 查看进度

```bash
auto-code status
```

展示项目信息、工作流阶段、功能列表状态、会话记录的终端看板。

### 恢复会话

```bash
auto-code resume              # 列出所有可恢复的会话
auto-code resume <session-id> # 恢复指定会话
```

利用 Agent 原生的会话恢复机制（`claude --resume` / `codex --resume`），回到之前的工作上下文继续优化。

## 功能配置文件说明

### config.yaml

```yaml
name: my-project
description: 项目描述
techStack:
  - React
  - Node.js
  - TypeScript
  - PostgreSQL
agent: claude          # claude 或 codex
rules:
  - TypeScript strict mode
  - ESLint + Prettier 代码规范
  - RESTful API 设计
createdAt: "2026-04-29T00:00:00.000Z"
updatedAt: "2026-04-29T00:00:00.000Z"
```

### features.yaml

```yaml
features:
  - id: 1
    name: 用户认证
    description: 用户注册、登录、权限管理
    priority: high
    status: completed        # pending | planned | in_progress | completed | failed
    planFile: .auto-code/plans/01-plan.md
    execSessionId: abc123...
  - id: 2
    name: 数据管理
    description: CRUD 基础数据管理
    priority: high
    status: pending
```

## 技术栈

- TypeScript
- [Commander.js](https://github.com/tj/commander.js) — CLI 框架
- [Inquirer.js](https://github.com/SBoudrias/Inquirer.js) — 交互式提示
- [Chalk](https://github.com/chalk/chalk) — 终端样式
- [Ora](https://github.com/sindresorhus/ora) — 加载动画
- [cli-table3](https://github.com/cli-table/cli-table3) — 终端表格
- [YAML](https://github.com/eemeli/yaml) — YAML 解析

## 依赖

- 需要安装 [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 或 [Codex](https://github.com/openai/codex) CLI
- Node.js >= 18

## 开发

```bash
npm run build    # 编译
npm run dev      # 监听编译
npm start        # 运行
```

全局安装当前包（用于命令行），用：npm install -g .
