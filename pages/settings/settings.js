const api = require('../../utils/api')
const fmt = require('../../utils/format')

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

function appVersion() {
  try {
    const info = wx.getAccountInfoSync && wx.getAccountInfoSync()
    const v = info && info.miniProgram && info.miniProgram.version
    return v || '1.0.0'
  } catch (e) {
    return '1.0.0'
  }
}

Page({
  data: {
    loaded: false,
    loadError: '',
    openChain: false,
    saving: false,
    version: '1.0.0'
  },

  onShow() {
    this.setData({ version: appVersion() })
    this.load()
  },

  load() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return Promise.resolve()
    }
    return api.me().then((me) => {
      app.setLogin(app.globalData.token, me)
      this.setData({
        loaded: true,
        loadError: '',
        openChain: !!(me.prefs && me.prefs.openReversalChainOnTap)
      })
    }).catch((err) => {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      this.setData({ loadError: (err && err.message) || '加载失败' })
    })
  },

  togglePref(e) {
    if (this.data.saving || !this.data.loaded) return
    const value = !!e.detail.value
    const prev = this.data.openChain
    this.setData({ openChain: value, saving: true })
    api.putPrefs({ openReversalChainOnTap: value }).then(() => {
      this.setData({ saving: false })
    }).catch((err) => {
      this.setData({ openChain: prev, saving: false })
      fmt.toastError(err)
    })
  },

  logout() {
    fmt.confirmThen('退出登录', '退出后需要重新登录才能查看家庭账本。', () => {
      const app = getApp()
      app.clearLogin()
      app.markManualLogout()
      wx.reLaunch({ url: '/pages/login/login' })
    })
  }
})
