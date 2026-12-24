const api = require('../../utils/api')

/**
 * 管理员专区首页：概览 + 五个入口（对齐 baby-growth 管理员专区）。
 *
 * 这一页只回答两个问题：现在有多少人在用，以及要去哪里做事。
 * 具体写操作都在二级页；`/api/admin/overview` 对非管理员返回 403/3001，
 * 页面把它画成「没有管理员权限」即可。
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',
    overview: null
  },

  onShow() {
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  async load() {
    this.setData({ state: this.data.overview ? this.data.state : 'loading', errorText: '' })
    try {
      const overview = await api.adminOverview()
      this.setData({ state: 'ready', overview })
    } catch (err) {
      if (this.isAuthError(err)) {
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

  isAuthError(err) {
    return err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003)
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.load()
  },

  onBack() {
    wx.navigateBack()
  },

  onOpenUsers() {
    wx.navigateTo({ url: '/pages/admin-users/admin-users' })
  },

  onOpenConfig() {
    wx.navigateTo({ url: '/pages/admin-config/admin-config' })
  },

  onOpenInvites() {
    wx.navigateTo({ url: '/pages/admin-invites/admin-invites' })
  },

  onOpenAudits() {
    wx.navigateTo({ url: '/pages/admin-audit/admin-audit' })
  },

  onOpenRoleTemplates() {
    wx.navigateTo({ url: '/pages/admin-role-templates/admin-role-templates' })
  }
})
