# family-finance-miniprogram

家庭记账小程序的原生微信前端（WXML / WXSS / JS）。通过 HTTP API 与服务端 `family-finance/` 交互。

## 目录约定

- `pages/` —— 小程序页面
- `utils/` —— 请求封装与公共工具
- `docs/` —— 随仓库分发的前端说明
- 过程文件一律放工作区 `../ai_agents/`，不进本仓库

## 配置

- `project.config.json` —— 项目配置，真实 AppID 只放本地，不提交
- 服务端地址固定为 `https://finance.super6.top`，所有环境共用；openid 等运行时数据只放本地

## 页面（V1，17 页，纯原生 WXML / WXSS / JS）

| 页面 | 路径 | 说明 |
|---|---|---|
| 登录 | `pages/login/login` | 密码登录 / 短信验证码登录（图形验证码）/ 邀请码开通 / 微信静默登录 |
| 首页 | `pages/index/index` | 账本月度汇总与净资产、待办（确认/跳过）、预算超支提醒、最近流水、功能入口、账本邀请接受 |
| 创建账本 | `pages/ledger-create/ledger-create` | 名称 + 可选类别模板 |
| 记一笔 / 修改 | `pages/record-edit/record-edit` | 六类业务：收入/支出/退款/调拨（含借入）/期初/余额调整；还款本息三口径、标签、归属人、补记；修改=冲红+更正 |
| 流水明细 | `pages/records/records` | 有效态 / 全部物理记录（审计）、类型筛选、分页加载 |
| 流水详情 | `pages/record-detail/record-detail` | 当前有效态、已退/可退金额、有效退款、按 operationId 分组的冲红更正链；修改/退款/删除 |
| 统计 | `pages/stats/stats` | 汇总（现金流/会计口径切换）、按类别、趋势（月/日）、按人员、财产视图、预算对比入口 |
| 账户 | `pages/accounts/accounts` | 新增（含期初可为负）、编辑（名称/尾号/信用额度/备注）、期初补录、禁用/恢复、删除（须余额为 0）、余额调整入口 |
| 资产 | `pages/assets/assets` | 买入（只买一次）、编辑（名称/代码/起止日/预期收益/备注）、分批提取（自动成本调拨+差额收支/投资亏损标记）、排除首页净资产、到期/处置 |
| 负债 | `pages/liabilities/liabilities` | 存量贷款（opening）/ 新借入（borrow）登记、编辑（名称/类型/关联账户/归属人/起止日/备注）、剩余本金、还款入口 |
| 长期计划 | `pages/plans/plans` | 系列头创建+首期待办、计划详情、唯一待办确认/跳过/修改（含本息校验）、暂停/恢复/结束、游标校正、按期预设增删改、待办记录（全部/活跃/待确认/冻结） |
| 预算 | `pages/budgets/budgets` | 按月/按年、预算 vs 实际（子超父标黄、超支标红）、新增加入与保存（0=清除） |
| 类别标签 | `pages/categories/categories` | 收支类别树（3 级）、新增/编辑（名称/颜色/排序）/停用启用、套用模板（选择时预览收支类别）、标签增删改（含颜色） |
| 审计 | `pages/audit/audit` | 链完整性校验（fromSeq）、配置事件时间线、全部物理流水入口 |
| 成员权限 | `pages/members/members` | 成员列表、改角色/移除（owner）、邀请与撤销、角色权限矩阵开关（审计者恒只读） |
| 我的 | `pages/me/me` | 资料/用户名、改/设密码、偏好开关、我的账本切换/改名/归档、收到的邀请、退出 |
| 平台管理端 | `pages/admin/admin` | 用户查询/详情（角色、凭证、能力）/启停/角色/能力覆盖、系统配置、注册邀请生成与撤销、系统审计日志、账本角色模板 |

接口对照与错误处理约定见 [docs/api-integration.md](docs/api-integration.md)；`utils/request.js` 负责 Bearer token、响应壳拆包与错误对象，`utils/api.js` 封装全部 94 个后端接口，`utils/format.js` 提供金额/日期/枚举/视图映射工具。

## 协议

AGPL-3.0，见 [LICENSE](LICENSE)。
