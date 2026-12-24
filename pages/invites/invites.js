const api = require('../../utils/api')
const fmt = require('../../utils/format')

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

function expireLabel(ms) {
  if (!ms) return ''
  const remain = Number(ms) - Date.now()
  if (remain <= 0) return '已过期'
  const days = Math.ceil(remain / 86400000)
  return '有效期至 ' + fmt.formatTime(ms) + '（还剩 ' + days + ' 天）'
}

Page({
  data: {
    state: 'loading',
    errorText: '',
    items: [],
    working: false
  },

  onShow() {
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  load() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return Promise.resolve()
    }
    if (this.data.state !== 'ready') {
      this.setData({ state: 'loading', errorText: '' })
    }
    return api.ledgerInvites().then((list) => {
      const rows = (list || []).map((i) => ({
        id: i.id,
        ledgerId: i.ledgerId,
        ledgerName: i.ledgerName || '家庭账本',
        inviterName: i.inviterName || '家人',
        presetRoleName: i.presetRoleName || '成员',
        expireText: expireLabel(i.expireAt)
      }))
      this.setData({ state: 'ready', items: rows })
    }).catch((err) => {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      this.setData({ state: 'error', errorText: (err && err.message) || '加载失败' })
    })
  },

  onRetry() {
    this.setData({ state: 'loading', errorText: '' })
    this.load()
  },

  onAccept(e) {
    if (this.data.working) return
    const id = e.currentTarget.dataset.id
    const item = this.data.items.find((i) => i.id === id)
    if (!item) return
    wx.showModal({
      title: '加入「' + item.ledgerName + '」？',
      content: '角色：' + item.presetRoleName + '。加入后可在「我的 → 账本切换」切换账本。',
      confirmText: '加入',
      success: (res) => {
        if (!res.confirm) return
        this.doAccept(item)
      }
    })
  },

  doAccept(item) {
    this.setData({ working: true })
    wx.showLoading({ title: '加入中', mask: true })
    api.acceptLedgerInvite(item.id).then((res) => {
      wx.hideLoading()
      if (res && res.ledger) getApp().setLedger(res.ledger)
      this.removeItem(item.id)
      this.setData({ working: false })
      wx.showToast({ title: '已加入账本', icon: 'success' })
    }).catch((err) => {
      wx.hideLoading()
      this.setData({ working: false })
      const code = err && err.code
      if (code === 4008 || code === 5003) {
        this.removeItem(item.id)
        wx.showToast({ title: '这条邀请已失效', icon: 'none' })
        return
      }
      if (code === 5009) {
        this.removeItem(item.id)
        wx.showToast({ title: '你已是该账本成员', icon: 'none' })
        return
      }
      fmt.toastError(err)
    })
  },

  removeItem(id) {
    this.setData({ items: this.data.items.filter((i) => i.id !== id) })
  }
})
