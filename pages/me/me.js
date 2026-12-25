const api = require('../../utils/api')
const share = require('../../utils/share')
const ledgerUtil = require('../../utils/ledger')

function firstChar(text) {
  const s = String(text || '').trim()
  return s ? s.charAt(0) : '我'
}

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

/**
 * 「我的」Tab（入口集散页）：
 * 账号卡 → 当前账本卡（含账本快切）→ 账本内入口组 → 互动/设置组 → 协议组 → 管理员专区。
 * 退出登录统一收在「设置」页；账本切换口径与首页账本 sheet、账本管理页一致（utils/ledger.js）。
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

      const rawList = list || []
      this.rawById = {}
      rawList.forEach((l) => { this.rawById[l.id] = l })

      const rawCurrent = rawList.find((l) => l.id === app.globalData.ledgerId) || rawList[0] || null
      if (rawCurrent) app.setLedger(rawCurrent)
      else app.setLedger(null)

      const currentId = rawCurrent ? rawCurrent.id : ''
      const rows = rawList.map((l) => ledgerUtil.row(l, currentId))

      this.setData({
        state: 'ready',
        me,
        initial: firstChar(me.nickname || me.username || '我'),
        ledgers: rows,
        current: rawCurrent ? ledgerUtil.row(rawCurrent, currentId) : null,
        pendingCount: (invites || []).length
      })
    }).catch((err) => {
      if (isAuthError(err)) {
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
    if (!id) return
    if (this.data.current && id === this.data.current.id) return
    const raw = (this.rawById || {})[id]
    if (!raw) return
    getApp().setLedger(raw)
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

  onOpenImport() {
    wx.navigateTo({ url: '/pages/import/import' })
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

  // ------------------------------------------------------------------ 管理员

  onOpenAdmin() {
    wx.navigateTo({ url: '/pages/admin/admin' })
  }
})
