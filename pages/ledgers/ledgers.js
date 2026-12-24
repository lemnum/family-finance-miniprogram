const api = require('../../utils/api')
const fmt = require('../../utils/format')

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
    if (this.data.ledgers.length === 0) {
      this.setData({ state: 'loading', errorText: '' })
    }
    return api.ledgers().then((list) => {
      const arr = list || []
      if (!app.globalData.ledgerId && arr.length > 0) {
        app.setLedger(arr[0])
      }
      let currentId = app.globalData.ledgerId
      if (arr.length > 0 && !arr.some((l) => l.id === currentId)) {
        app.setLedger(arr[0])
        currentId = arr[0].id
      }
      if (arr.length === 0) {
        app.setLedger(null)
        currentId = ''
      }
      const rows = arr.map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        statusText: l.status === 'archived' ? '已归档（只读）' : '正常',
        isOwner: !!l.isOwner,
        roleText: l.isOwner ? '创建者' : (l.myRoleCode === 'auditor' ? '审计者' : '维护者'),
        memberCount: l.memberCount || 0,
        current: l.id === currentId
      }))
      this.setData({ state: 'ready', ledgers: rows, currentId })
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
    const row = this.data.ledgers.find((l) => l.id === id)
    if (!row || id === this.data.currentId) return
    const app = getApp()
    app.setLedger({ id: row.id, name: row.name, status: row.status, isOwner: row.isOwner })
    wx.switchTab({ url: '/pages/index/index' })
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
