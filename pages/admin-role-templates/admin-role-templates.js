const api = require('../../utils/api')
const fmt = require('../../utils/format')

/**
 * 账本角色模板（管理员）。
 *
 * 这一页改的是**模板**：新建账本时被整份拷走的那张表。
 *   1. 只影响此后新建的账本。已建账本是快照，读取时不回落模板——页面上必须写明。
 *   2. 不提供"同步到所有账本"：一次手滑就改掉所有既有账本的配置，而这事没法撤销。
 *   3. 审计者（auditor）只读：服务端对 allow=1 直接回 1016，所以这里把开关画灰。
 */
const PERMS = [
  { code: 'record.write', hint: '记一笔、修改、删除、冲红' },
  { code: 'plan.write', hint: '长期计划与预设' },
  { code: 'budget.write', hint: '月度 / 季度 / 年度预算' },
  { code: 'asset.write', hint: '资产登记与变动' },
  { code: 'liability.write', hint: '负债登记与还款' },
  { code: 'tag.write', hint: '标签增删改' },
  { code: 'category.write', hint: '收支类别维护' },
  { code: 'account.write', hint: '账户维护与期初' }
]

Page({
  data: {
    /** loading | forbidden | error | ready */
    state: 'loading',
    errorText: '',

    roles: [],
    activeRole: '',
    readonly: false,
    rows: [],
    savingPerm: ''
  },

  /** roleCode → { permCode: allow } */
  matrix: {},

  onShow() {
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  async load() {
    this.setData({ state: this.data.roles.length ? this.data.state : 'loading', errorText: '' })
    try {
      const view = await api.roleTemplates()
      const roles = (view && view.roles) || []
      if (!roles.length) {
        this.setData({ state: 'error', errorText: '模板里没有角色，先检查数据库迁移' })
        return
      }
      this.matrix = {}
      roles.forEach((role) => {
        const row = {}
        ;(role.permissions || []).forEach((p) => {
          row[p.permCode] = Boolean(p.allow)
        })
        this.matrix[role.roleCode] = row
      })
      const activeRole = roles.some((r) => r.roleCode === this.data.activeRole)
        ? this.data.activeRole
        : roles[0].roleCode
      this.setData({ state: 'ready', roles })
      this.showRole(activeRole)
    } catch (err) {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err.httpStatus === 403 || err.code === 3001 || err.code === 3007) {
        this.setData({ state: 'forbidden' })
        return
      }
      this.setData({ state: 'error', errorText: err.message || '加载失败' })
    }
  },

  onSwitchRole(e) {
    const roleCode = e.currentTarget.dataset.role
    if (!roleCode || roleCode === this.data.activeRole) return
    this.showRole(roleCode)
  },

  showRole(roleCode) {
    const row = this.matrix[roleCode] || {}
    this.setData({
      activeRole: roleCode,
      readonly: roleCode === 'auditor',
      rows: PERMS.map((perm) => ({
        permCode: perm.code,
        title: fmt.LEDGER_PERM_LABEL[perm.code] || perm.code,
        hint: perm.hint,
        allow: Boolean(row[perm.code])
      }))
    })
  },

  async onToggle(e) {
    const roleCode = this.data.activeRole
    const permCode = e.currentTarget.dataset.perm
    const allow = Boolean(e.detail.value)
    if (this.data.readonly || this.data.savingPerm) {
      // 开关已被画灰；万一触发，把状态还原回去
      this.showRole(roleCode)
      return
    }
    this.setData({ savingPerm: permCode })
    try {
      const updated = await api.putRoleTemplatePerm(roleCode, permCode, allow)
      const row = {}
      ;(updated.permissions || []).forEach((p) => {
        row[p.permCode] = Boolean(p.allow)
      })
      this.matrix[roleCode] = row
      this.showRole(roleCode)
    } catch (err) {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      wx.showModal({ title: '没有保存', content: err.message || '请稍后再试', showCancel: false })
      // 还原开关
      this.showRole(roleCode)
    } finally {
      this.setData({ savingPerm: '' })
    }
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.load()
  },

  onBack() {
    wx.navigateBack()
  }
})

function isAuthError(err) {
  return !!(err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003))
}
