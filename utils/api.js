// 接口调用集合：路径与 family-finance/docs/api/ 保持一致（共 103 个接口）
const http = require('./request')

const L = (ledgerId) => '/api/ledgers/' + ledgerId

module.exports = {
  // ---------- auth（12） ----------
  captcha: () => http.request({ url: '/api/auth/captcha', method: 'GET', auth: false }),
  smsSend: (data) => http.request({ url: '/api/auth/sms/send', method: 'POST', data, auth: false }),
  loginSilent: (code) => http.request({ url: '/api/auth/login/silent', method: 'POST', data: { code }, auth: false }),
  loginSms: (data) => http.request({ url: '/api/auth/login/sms', method: 'POST', data, auth: false }),
  loginPassword: (username, password, ticket) =>
    http.request({
      url: '/api/auth/login/password',
      method: 'POST',
      data: ticket ? { username, password, ticket } : { username, password },
      auth: false
    }),
  redeemInvite: (code, ticket) =>
    http.request({ url: '/api/auth/invite/redeem', method: 'POST', data: { code, ticket }, auth: false }),
  me: () => http.get('/api/me'),
  patchMe: (data) => http.patch('/api/me', data),
  putPassword: (data) => http.put('/api/me/password', data),
  putPrefs: (data) => http.put('/api/me/prefs', data),
  ledgerInvites: () => http.get('/api/me/ledger-invites'),
  acceptLedgerInvite: (id) => http.post('/api/me/ledger-invites/' + id + '/accept'),

  // ---------- ledger（16） ----------
  ledgers: () => http.get('/api/ledgers'),
  createLedger: (data) => http.post('/api/ledgers', data),
  ledger: (id) => http.get('/api/ledgers/' + id),
  patchLedger: (id, data) => http.patch('/api/ledgers/' + id, data),
  archiveLedger: (id) => http.post('/api/ledgers/' + id + '/archive'),
  leaveLedger: (id) => http.post('/api/ledgers/' + id + '/leave'),
  transferOwner: (id, targetMemberId) => http.post('/api/ledgers/' + id + '/transfer-owner', { targetMemberId }),
  members: (id, status) => http.get('/api/ledgers/' + id + '/members', { status }),
  patchMember: (id, memberId, data) => http.patch('/api/ledgers/' + id + '/members/' + memberId, data),
  removeMember: (id, memberId) => http.del('/api/ledgers/' + id + '/members/' + memberId),
  putMemberRemark: (id, memberId, remark) =>
    http.put('/api/ledgers/' + id + '/members/' + memberId + '/remark', { remark }),
  roles: (id) => http.get('/api/ledgers/' + id + '/roles'),
  putRolePermission: (id, roleCode, permCode, allow) =>
    http.put('/api/ledgers/' + id + '/roles/' + roleCode + '/permissions/' + permCode, { allow: allow ? 1 : 0 }),
  createLedgerInvite: (id, data) => http.post('/api/ledgers/' + id + '/invites', data),
  ledgerInvitesOf: (id, status) => http.get('/api/ledgers/' + id + '/invites', { status }),
  revokeLedgerInvite: (id, inviteId) => http.post('/api/ledgers/' + id + '/invites/' + inviteId + '/revoke'),

  // ---------- master（25） ----------
  categoryTemplates: () => http.get('/api/category-templates'),
  categoryTemplate: (key) => http.get('/api/category-templates/' + key),
  categories: (ledgerId, includeDisabled) => http.get(L(ledgerId) + '/categories', { includeDisabled }),
  createCategory: (ledgerId, data) => http.post(L(ledgerId) + '/categories', data),
  patchCategory: (ledgerId, categoryId, data) => http.patch(L(ledgerId) + '/categories/' + categoryId, data),
  applyTemplate: (ledgerId, templateKey) => http.post(L(ledgerId) + '/categories/apply-template', { templateKey }),
  tags: (ledgerId) => http.get(L(ledgerId) + '/tags'),
  createTag: (ledgerId, data) => http.post(L(ledgerId) + '/tags', data),
  patchTag: (ledgerId, tagId, data) => http.patch(L(ledgerId) + '/tags/' + tagId, data),
  deleteTag: (ledgerId, tagId) => http.del(L(ledgerId) + '/tags/' + tagId),
  accounts: (ledgerId, status) => http.get(L(ledgerId) + '/accounts', { status }),
  createAccount: (ledgerId, data) => http.post(L(ledgerId) + '/accounts', data),
  account: (ledgerId, accountId) => http.get(L(ledgerId) + '/accounts/' + accountId),
  patchAccount: (ledgerId, accountId, data) => http.patch(L(ledgerId) + '/accounts/' + accountId, data),
  deleteAccount: (ledgerId, accountId) => http.del(L(ledgerId) + '/accounts/' + accountId),
  accountOpening: (ledgerId, accountId, data) => http.post(L(ledgerId) + '/accounts/' + accountId + '/opening', data),
  assets: (ledgerId, params) => http.get(L(ledgerId) + '/assets', params),
  createAsset: (ledgerId, data) => http.post(L(ledgerId) + '/assets', data),
  asset: (ledgerId, assetId) => http.get(L(ledgerId) + '/assets/' + assetId),
  patchAsset: (ledgerId, assetId, data) => http.patch(L(ledgerId) + '/assets/' + assetId, data),
  extractAsset: (ledgerId, assetId, data) => http.post(L(ledgerId) + '/assets/' + assetId + '/extract', data),
  liabilities: (ledgerId, status) => http.get(L(ledgerId) + '/liabilities', { status }),
  createLiability: (ledgerId, data) => http.post(L(ledgerId) + '/liabilities', data),
  liability: (ledgerId, liabilityId) => http.get(L(ledgerId) + '/liabilities/' + liabilityId),
  patchLiability: (ledgerId, liabilityId, data) => http.patch(L(ledgerId) + '/liabilities/' + liabilityId, data),

  // ---------- records（5） ----------
  records: (ledgerId, params) => http.get(L(ledgerId) + '/records', params),
  recordDetail: (ledgerId, logicalId) => http.get(L(ledgerId) + '/records/' + logicalId),
  createRecord: (ledgerId, data) => http.post(L(ledgerId) + '/records', data),
  updateRecord: (ledgerId, logicalId, data) => http.put(L(ledgerId) + '/records/' + logicalId, data),
  deleteRecord: (ledgerId, logicalId) => http.del(L(ledgerId) + '/records/' + logicalId),

  // ---------- plan-budget（17） ----------
  plans: (ledgerId, status) => http.get(L(ledgerId) + '/plans', { status }),
  createPlan: (ledgerId, data) => http.post(L(ledgerId) + '/plans', data),
  plan: (ledgerId, planId) => http.get(L(ledgerId) + '/plans/' + planId),
  patchPlan: (ledgerId, planId, data) => http.patch(L(ledgerId) + '/plans/' + planId, data),
  pausePlan: (ledgerId, planId) => http.post(L(ledgerId) + '/plans/' + planId + '/pause'),
  resumePlan: (ledgerId, planId) => http.post(L(ledgerId) + '/plans/' + planId + '/resume'),
  endPlan: (ledgerId, planId) => http.post(L(ledgerId) + '/plans/' + planId + '/end'),
  presets: (ledgerId, planId) => http.get(L(ledgerId) + '/plans/' + planId + '/presets'),
  createPreset: (ledgerId, planId, data) => http.post(L(ledgerId) + '/plans/' + planId + '/presets', data),
  updatePreset: (ledgerId, planId, presetId, data) => http.put(L(ledgerId) + '/plans/' + planId + '/presets/' + presetId, data),
  deletePreset: (ledgerId, planId, presetId) => http.del(L(ledgerId) + '/plans/' + planId + '/presets/' + presetId),
  pendings: (ledgerId, params) => http.get(L(ledgerId) + '/pendings', params),
  patchPending: (ledgerId, pendingId, data) => http.patch(L(ledgerId) + '/pendings/' + pendingId, data),
  confirmPending: (ledgerId, pendingId, data) => http.post(L(ledgerId) + '/pendings/' + pendingId + '/confirm', data || {}),
  skipPending: (ledgerId, pendingId) => http.post(L(ledgerId) + '/pendings/' + pendingId + '/skip'),
  budgets: (ledgerId, periodType, periodKey) => http.get(L(ledgerId) + '/budgets', { periodType, periodKey }),
  putBudgets: (ledgerId, data) => http.put(L(ledgerId) + '/budgets', data),

  // ---------- stats（9） ----------
  home: (ledgerId, month) => http.get(L(ledgerId) + '/home', { month }),
  statsSummary: (ledgerId, params) => http.get(L(ledgerId) + '/stats/summary', params),
  statsByCategory: (ledgerId, params) => http.get(L(ledgerId) + '/stats/by-category', params),
  statsTrend: (ledgerId, params) => http.get(L(ledgerId) + '/stats/trend', params),
  statsByOwner: (ledgerId, params) => http.get(L(ledgerId) + '/stats/by-owner', params),
  statsProperty: (ledgerId) => http.get(L(ledgerId) + '/stats/property'),
  budgetVsActual: (ledgerId, params) => http.get(L(ledgerId) + '/stats/budget-vs-actual', params),
  events: (ledgerId, params) => http.get(L(ledgerId) + '/events', params),
  verifyChain: (ledgerId, fromSeq) => http.post(L(ledgerId) + '/audit/verify', { fromSeq }),

  // ---------- import（6） ----------
  importPreview: (ledgerId, opts) => {
    const formData = { source: opts.source }
    const zipCode = opts.password
    if (zipCode) formData['password'] = zipCode
    return http.upload(L(ledgerId) + '/imports/preview', opts.filePath, formData)
  },
  commitImport: (ledgerId, data) => http.post(L(ledgerId) + '/imports', data),
  importRules: (ledgerId) => http.get(L(ledgerId) + '/import-rules'),
  saveImportRule: (ledgerId, data) => http.post(L(ledgerId) + '/import-rules', data),
  deleteImportRule: (ledgerId, ruleId) => http.del(L(ledgerId) + '/import-rules/' + ruleId),

  // ---------- admin（14） ----------
  adminOverview: () => http.get('/api/admin/overview'),
  adminUsers: (params) => http.get('/api/admin/users', params),
  adminUser: (userId) => http.get('/api/admin/users/' + userId),
  patchUserStatus: (userId, status) => http.patch('/api/admin/users/' + userId + '/status', { status }),
  putUserRoles: (userId, roleCodes) => http.put('/api/admin/users/' + userId + '/roles', { roleCodes }),
  putUserCapabilities: (userId, items) => http.put('/api/admin/users/' + userId + '/capabilities', { items }),
  adminConfig: () => http.get('/api/admin/config'),
  putAdminConfig: (key, value) => http.put('/api/admin/config/' + key, { value }),
  regInvites: (params) => http.get('/api/admin/registration-invites', params),
  createRegInvite: (data) => http.post('/api/admin/registration-invites', data),
  revokeRegInvite: (id) => http.post('/api/admin/registration-invites/' + id + '/revoke'),
  adminLogs: (params) => http.get('/api/admin/admin-logs', params),
  roleTemplates: () => http.get('/api/admin/ledger-role-templates'),
  putRoleTemplatePerm: (roleCode, permCode, allow) =>
    http.put('/api/admin/ledger-role-templates/' + roleCode + '/permissions/' + permCode, { allow: allow ? 1 : 0 })
}
