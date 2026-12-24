const api = require('../../utils/api')
const fmt = require('../../utils/format')
const share = require('../../utils/share')

function firstChar(text) {
  const s = String(text || '').trim()
  return s ? s.charAt(0) : '我'
}

function roleLabel(ledger) {
  if (ledger.isOwner) return '创建者'
  return ledger.myRoleCode === 'auditor' ? '审计者' : '维护者'
}

/**
 * 「我的」Tab（参考 baby-growth 的入口页）：
 * 顶部账号卡 → 当前账本卡+账本快切 → 账本组 → 互动/设置组 → 协议组 → 管理员专区 → 退出登录。
 * 这一页只做入口集散，表单类操作放到 pages/profile、pages/settings 等独立页。
 */
Page({
  data: {
    /** loading | needLogin | error | ready */
    state: 'loading',
    errorText: '',

    me: null,
    initial: '',

    ledgers: [],
    current: null,

    pendingCount: 0
  },

  /** 右上角「··· → 转发给朋友」与「推荐给朋友」按钮共用的转发卡片 */
  onShareAppMessage() {
    return share.appShareMessage()
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setSelected(3)
    }
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  load() {
    const app = getApp()
    if (!this.data.me || this.data.state === 'loading') {
      this.setData({ state: 'loading', errorText: '' })
    } else {
      this.setData({ errorText: '' })
    }
    if (!app.globalData.token) {
      this.setData({ state: 'needLogin' })
      return Promise.resolve()
    }
    return Promise.all([
      api.me(),
      api.ledgers(),
      api.ledgerInvites().catch(() => [])
    ]).then(([me, list, invites]) => {
      app.setLogin(app.globalData.token, me)

      const rows = (list || []).map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        statusText: l.status === 'archived' ? '已归档（只读）' : '正常',
        isOwner: !!l.isOwner,
        roleText: roleLabel(l),
        memberCount: l.memberCount || 0
      }))

      let currentRow = rows.find((r) => r.id === app.globalData.ledgerId) || rows[0] || null
      const raw = (list || []).find((l) => currentRow && l.id === currentRow.id) || null
      if (raw) {
        app.setLedger(raw)
        currentRow = Object.assign({}, currentRow, { current: true })
      } else {
        app.setLedger(null)
        currentRow = null
      }

      this.setData({
        state: 'ready',
        me,
        initial: firstChar(me.nickname || me.username || '我'),
        ledgers: rows,
        current: currentRow,
        pendingCount: (invites || []).length
      })
    }).catch((err) => {
      if (err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401)) {
        this.setData({ state: 'needLogin' })
        return
      }
      this.setData({ state: 'error', errorText: (err && err.message) || '加载失败' })
    })
  },

  onRetry() {
    this.setData({ state: 'loading', errorText: '' })
    this.load()
  },

  onOpenLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  },

  // ------------------------------------------------------------------ 账号

  onOpenProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  },

  // ------------------------------------------------------------------ 账本

  onSwitchLedger(e) {
    const id = e.currentTarget.dataset.id
    const picked = this.data.ledgers.find((l) => l.id === id)
    if (!picked) return
    if (this.data.current && picked.id === this.data.current.id) return
    const app = getApp()
    app.setLedger({ id: picked.id, name: picked.name, status: picked.status, isOwner: picked.isOwner })
    this.load()
  },

  onCreateLedger() {
    wx.navigateTo({ url: '/pages/ledger-create/ledger-create' })
  },

  onOpenLedgers() {
    wx.navigateTo({ url: '/pages/ledgers/ledgers' })
  },

  onOpenMembers() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/members/members' })
  },

  onOpenAccounts() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/accounts/accounts?tab=account' })
  },

  onOpenCategories() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/categories/categories' })
  },

  onOpenPlans() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/plans/plans' })
  },

  onOpenBudgets() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/budgets/budgets' })
  },

  onOpenAudit() {
    if (!this.data.current) return
    wx.navigateTo({ url: '/pages/audit/audit' })
  },

  // ------------------------------------------------------------------ 互动 / 设置

  onOpenInvites() {
    wx.navigateTo({ url: '/pages/invites/invites' })
  },

  onOpenSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' })
  },

  // ------------------------------------------------------------------ 协议

  onOpenUserAgreement() {
    wx.navigateTo({ url: '/pages/agreement/agreement?type=user' })
  },

  onOpenPrivacyPolicy() {
    wx.navigateTo({ url: '/pages/agreement/agreement?type=privacy' })
  },

  // ------------------------------------------------------------------ 管理员 / 退出

  onOpenAdmin() {
    wx.navigateTo({ url: '/pages/admin/admin' })
  },

  onLogout() {
    fmt.confirmThen('退出登录', '退出后需要重新登录才能查看家庭账本。', () => {
      const app = getApp()
      app.clearLogin()
      app.markManualLogout()
      wx.reLaunch({ url: '/pages/login/login' })
    })
  }
})
