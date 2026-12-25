const api = require('../../utils/api')
const fmt = require('../../utils/format')

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

Page({
  data: {
    state: 'loading',
    errorText: '',
    me: null,
    editNickname: '',
    editUsername: '',
    savingProfile: false
  },

  onShow() {
    this.load()
  },

  load() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    if (!this.data.me) {
      this.setData({ state: 'loading', errorText: '' })
    }
    api.me().then((me) => {
      app.setLogin(app.globalData.token, me)
      this.setData({
        state: 'ready',
        me: {
          username: me.username,
          nickname: me.nickname || '',
          isAdmin: !!me.isAdmin,
          rolesText: (me.roles || []).join('、') || '普通用户',
          statusText: me.status === 'active' ? '正常' : me.status
        },
        editNickname: me.nickname || '',
        editUsername: me.username
      })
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

  // ------------------------------------------------------------------ 个人资料

  onNickname(e) {
    this.setData({ editNickname: e.detail.value })
  },

  onUsername(e) {
    this.setData({ editUsername: e.detail.value })
  },

  saveProfile() {
    if (this.data.savingProfile || !this.data.me) return
    const me = this.data.me
    const nickname = (this.data.editNickname || '').trim()
    const username = (this.data.editUsername || '').trim()
    const body = {}
    if (nickname !== (me.nickname || '')) body.nickname = nickname
    if (username !== me.username) body.username = username
    if (Object.keys(body).length === 0) {
      wx.showToast({ title: '没有修改', icon: 'none' })
      return
    }
    if (body.username && !/^[a-z][a-z0-9_]{3,19}$/.test(body.username)) {
      wx.showToast({ title: '用户名需 4–20 位，小写字母开头', icon: 'none' })
      return
    }
    this.setData({ savingProfile: true })
    api.patchMe(body).then((updated) => {
      const app = getApp()
      app.setLogin(app.globalData.token, updated)
      this.setData({ savingProfile: false })
      wx.showToast({ title: '资料已保存', icon: 'success' })
      this.load()
    }).catch((err) => {
      this.setData({ savingProfile: false })
      fmt.toastError(err)
    })
  }
})
