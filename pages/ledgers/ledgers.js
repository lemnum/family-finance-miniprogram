const api = require('../../utils/api')
const fmt = require('../../utils/format')
const ledgerUtil = require('../../utils/ledger')

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

Page({
  data: {
    state: 'loading',
    errorText: '',
    ledgers: [],
    currentId: ''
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
    return api.ledgers().then((list) => {
      const arr = list || []
      this.rawLedgers = arr
      let currentId = app.globalData.ledgerId
      if (arr.length > 0) {
        const cur = arr.find((l) => l.id === currentId) || arr[0]
        if (!app.globalData.ledgerId || cur.id !== app.globalData.ledgerId) app.setLedger(cur)
        currentId = cur.id
      } else {
        app.setLedger(null)
        currentId = ''
      }
      const rows = arr.map((l) => ledgerUtil.row(l, currentId))
      this.setData({ state: 'ready', errorText: '', ledgers: rows, currentId })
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

  switchLedger(e) {
    const id = e.currentTarget.dataset.id
    if (!id || id === this.data.currentId) return
    const raw = (this.rawLedgers || []).find((l) => l.id === id)
    if (!raw) return
    getApp().setLedger(raw)
    wx.showToast({ title: '已切换到「' + raw.name + '」', icon: 'none' })
    setTimeout(() => wx.switchTab({ url: '/pages/index/index' }), 300)
  },

  openMembers(e) {
    const id = e.currentTarget.dataset.id
    const raw = (this.rawLedgers || []).find((l) => l.id === id)
    if (!raw) return
    if (id !== this.data.currentId) getApp().setLedger(raw)
    wx.navigateTo({ url: '/pages/members/members' })
  },

  renameLedger(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '重命名账本',
      editable: true,
      content: name,
      placeholderText: '输入新名称（≤32 字）',
      success: (r) => {
        if (!r.confirm) return
        const nn = (r.content || '').trim()
        if (!nn || nn === name) return
        if (nn.length > 32) {
          wx.showToast({ title: '名称不能超过 32 字', icon: 'none' })
          return
        }
        api.patchLedger(id, { name: nn }).then(() => {
          wx.showToast({ title: '已重命名', icon: 'success' })
          this.load()
        }).catch(fmt.toastError)
      }
    })
  },

  archiveLedger(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('归档账本', '归档「' + name + '」后不可恢复，账本变为只读（仍可查看与链校验）。确认归档？', () => {
      api.archiveLedger(id).then(() => {
        wx.showToast({ title: '已归档', icon: 'none' })
        this.load()
      }).catch(fmt.toastError)
    })
  },

  goCreateLedger() {
    wx.navigateTo({ url: '/pages/ledger-create/ledger-create' })
  },

  goInvites() {
    wx.navigateTo({ url: '/pages/invites/invites' })
  }
})
