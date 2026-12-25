# 小程序接入说明（V1）

> 服务端接口契约的唯一来源：`family-finance` 仓库 `docs/api/`（总则 `README.md` + 分域 `auth.md` / `admin.md` / `ledger.md` / `master.md` / `records.md` / `plan-budget.md` / `stats.md` / `import.md`）。
> 本文件只写小程序端的接入约定，不复制契约字段。
> **阶段说明**：V1 前端只有本小程序仓库；Kuikly 客户端本期不实现，后续按同一契约迁移。

## 1. 基地址与请求封装

- 基地址固定为 `https://finance.super6.top`（`app.js` 中的 `API_BASE`），所有环境共用；需在微信公众平台把该域名加入 request 合法域名，无需本地配置。
- `utils/request.js` 在此之上补齐三件事：
  1. 统一拼 `Authorization: Bearer <token>`（无 token 或白名单接口不带）；
  2. 拆响应壳 `{ code, message, data }`：`code === 0` 时 `resolve(data)`，否则 `reject({ code, message, httpStatus })`；
  3. 按 HTTP 状态 / code 千位段分流（见 §2）。

## 2. 响应与错误处理

| 状态 / code 段 | 前端处理 |
|---|---|
| `200` + `code=0` | 取 `data` |
| `400` / `1xxx` | toast `message`（业务校验失败，用户可改后重试） |
| `401` / `2xxx`（`2001`/`2002`/`2003`） | 清本地 token → 重走静默登录；`2004`/`2005`/`2006`/`2007` 留在当前页提示 `message` |
| `403` / `3xxx` | 账号类（`3002`–`3005`）：拦截页；权限类（`3001`/`3006`/`3007`/`3013`）：不弹 toast，按「按钮不渲染」处理并刷新页面权限；`3008` 归档只读：toast 并置只读态 |
| `404` / `4xxx` | 空态或返回上一页（非成员/资源不存在统一为「不存在」，不要展示"无权限"） |
| `409` / `5xxx` | toast `message` + 刷新当前数据（并发 / 状态已被改） |
| `429` / `6xxx` | 按钮倒计时（短信类按 `resendAfterSec`；密码登录提示稍后再试） |
| `500` / `502` / `503` / `9xxx` | 整页错误态 + 重试按钮（`9002` 静默登录可自动重试一次） |

## 3. 登录态

- 登录成功响应 `{ token, me }`：token 存 `wx.setStorageSync('token', ...)`；`me` 放全局 `globalData.me`（`isAdmin`、`systemPermissions` 只用于渲染，服务端会重新校验）。
- 静默登录返回 `{ needPhone: true, ticket }` 时：保存 `ticket`（仅用于后续 `sms/send`、`login/sms`、`invite/redeem`），进入「手机号 / 邀请码」页。
- 退出登录：直接清 token 与 `me`（无服务端登出接口）。
- 收到 `401` 后重走 `login/silent`；若仍 `needPhone` 则回登录页。

## 4. 账本上下文

- 进入首页前调 `GET /api/ledgers`：无账本 → 建账引导页（`POST /api/ledgers`，可套 `category-templates`）；有账本 → 取上次选择（本地缓存 `currentLedgerId`，失效则取第一个）并放入 `globalData.ledger`。
- 每次切换账本清空该账本的页面缓存（明细/统计/首页数据）。
- 所有账本接口路径都带 `ledgerId`；页面内不要缓存权限判定结果跨账本复用（用 `GET /api/ledgers/{id}` 返回的 `permissions` / `isOwner`）。

## 5. 数据格式约定

- 金额是**分**（整数）：展示 `(fen / 100).toFixed(2)`；输入用字符串解析为整数分，避免浮点误差。
- 日期是 `YYYY-MM-DD` 字符串（不转时间戳）；时间戳字段（`createdAt` 等）是 UTC 毫秒，展示按本地时区格式化。
- 分页接口返回 `{ items, total, page, size, hasMore }`：触底加载以 `hasMore` 为准。
- 表单提交前在本地校验必填与限长（见契约 README §3）；服务端仍会再校验。

## 6. 主流程与接口对照（已实现页面：17 页）

| 页面 | 主要接口 |
|---|---|
| 启动 / 登录页 `pages/login/login` | `GET /auth/captcha`、`POST /auth/sms/send`、`POST /auth/login/sms`（带 ticket）、`POST /auth/login/silent`、`POST /auth/login/password`、`POST /auth/invite/redeem` |
| 首页 `pages/index/index` | `GET /me`、`GET /ledgers`、`GET /me/ledger-invites`、`POST /me/ledger-invites/{id}/accept`、`GET /ledgers/{id}/home`、`POST /pendings/{id}/confirm|skip` |
| 建账 `pages/ledger-create/ledger-create` | `GET /category-templates`、`POST /ledgers` |
| 记一笔 / 修改 `pages/record-edit/record-edit` | `POST /records`、`GET/PUT /records/{logicalRecordId}`、`GET /records?businessType=expense`（退款选择原支出）；辅助：`categories?includeDisabled=true`、`accounts`、`tags`、`members`、`liabilities` |
| 明细 `pages/records/records` | `GET /records?scope=effective|all`（分页、类型筛选） |
| 流水详情 `pages/record-detail/record-detail` | `GET /records/{logicalRecordId}`（effective / refunds / history）、`DELETE /records/{logicalRecordId}` |
| 统计 `pages/stats/stats` | `GET /stats/summary`（`expenseBasis=cash|accounting`）、`by-category`、`trend`（month/day）、`by-owner`、`property` |
| 账户 `pages/accounts/accounts` | `GET/POST /accounts`、`GET/PATCH/DELETE /accounts/{id}`、`POST /accounts/{id}/opening`、`GET /ledgers/{id}`（权限） |
| 资产 `pages/assets/assets` | `GET/POST /assets`、`GET/PATCH /assets/{id}`（编辑基础信息、排除首页、状态）、`POST /assets/{id}/extract` |
| 负债 `pages/liabilities/liabilities` | `GET/POST /liabilities`（`mode=opening|borrow`）、`GET/PATCH /liabilities/{id}`（编辑基础信息）、`GET /members`、`GET /ledgers/{id}` |
| 长期计划 `pages/plans/plans` | `GET/POST /plans`、`GET/PATCH /plans/{id}`（详情/游标校正）、`pause`/`resume`/`end`、`GET/POST/PUT/DELETE /plans/{id}/presets`（含编辑）、`GET /pendings`（状态筛选）、`PATCH /pendings/{id}`、`confirm`/`skip` |
| 预算 `pages/budgets/budgets` | `GET/PUT /budgets`、`GET /stats/budget-vs-actual` |
| 类别标签 `pages/categories/categories` | `GET/POST /categories`、`PATCH /categories/{id}`（名称/颜色/排序/状态）、`POST /categories/apply-template`、`GET /category-templates`、`GET /category-templates/{templateKey}`（预览）、`GET/POST/PATCH/DELETE /tags`（含颜色） |
| 审计 `pages/audit/audit` | `GET /events`、`POST /audit/verify`；跳转 `records?scope=all` |
| 成员权限 `pages/members/members` | `GET /members`、`PATCH/DELETE /members/{id}`、`GET /roles`、`PUT /roles/{roleCode}/permissions/{permCode}`、`GET/POST /invites`、`POST /invites/{id}/revoke` |
| 我的 `pages/me/me` | `GET/PATCH /me`、`PUT /me/password`、`PUT /me/prefs`、`GET /ledgers`、`PATCH /ledgers/{id}`、`POST /ledgers/{id}/archive`、`GET /me/ledger-invites`、`POST /me/ledger-invites/{id}/accept` |
| 平台管理端 `pages/admin/admin` | `GET /admin/users`、`GET /admin/users/{id}`（详情）、`PATCH /admin/users/{id}/status`、`PUT /admin/users/{id}/roles`、`PUT /admin/users/{id}/capabilities`、`GET/PUT /admin/config`、`GET/POST /admin/registration-invites`、`POST .../revoke`、`GET /admin/admin-logs`、`GET /admin/ledger-role-templates`、`PUT .../permissions/...` |
|账单导入 `pages/import/import` | `POST /imports/preview`（multipart：file + source + password）、`GET /import-rules`、`DELETE /import-rules/{ruleId}`；辅助：`GET /ledgers/{id}`（权限） |
|账单预览与入账 `pages/import-preview/import-preview` | 本地草稿编辑（筛选、批量改归属 / 账本 / 类别 / 账户、单行编辑）、`POST /imports`（整批一个事务：`items` + `remember`；映射「记住」可勾「仅自己」→ `scope=private`，缺省 `shared` 账本共享） |

> `utils/api.js` 封装后端 103 个接口（含账单导入 5 个，其中预览走 `wx.uploadFile` 的 multipart）；页面写按钮按 `GET /ledgers/{id}` 返回的 `permissions` 与 `isOwner` 渲染，后端仍会复核。
