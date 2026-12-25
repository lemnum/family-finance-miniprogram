# AGENTS.md — family-finance 小程序仓库

## 0. 硬约束

- 开始工作前先读工作区 `../ai_agents/AGENTS.md`（工作区说明事实源）、`../ai_agents/README-本机环境与过程手册.md`（本机环境事实与构建口径，不进库）与 `../ai_agents/README.md`（产品需求固化区索引），并遵守工作区根 `../AGENTS.md` §2 的工作节奏与交付约束。
- 提交身份 `lemnum <lemnum@outlook.com>`，SSH 签名，SHA-256 仓库，remote 别名 `github-lemnum`。
- 不得用 `--no-gpg-sign` / `--no-verify` 绕过签名与钩子。
- AppID / AppSecret / 域名 / openid / 手机号等敏感信息永不入库，只放本地配置。

## 1. 职责

本仓库只放原生小程序前端代码：页面、请求封装、登录态、静态资源。
不放入后端代码（那属于 `../family-finance/`）。

## 2. 目录

- `pages/` —— 页面
- `utils/` —— 请求封装与公共工具
- `components/` —— 跨页复用组件（底部弹层 sheet、空态 empty-state、流水行 record-row、期间条 period-bar）
- `custom-tab-bar/` —— 自定义 5 槽底栏（微信约定的根目录组件，中间凸起「记一笔」）
- `docs/` —— 随仓库分发的前端说明
- `test/` —— `node:test` 单元测试（`utils/` 纯函数与请求封装）；**不进小程序包**，运行方式 `node --test`（仓库根执行，Node 22+，无第三方依赖）
- 其余顶层目录需先在此登记再创建

## 3. 与后端交互

只通过 HTTP API 调用 `family-finance/`；不在前端写死后端内部实现或数据库结构。
