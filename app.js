// 全局状态：服务端地址固定为线上域名，所有环境共用
const API_BASE = 'https://finance.super6.top'

App({
  globalData: {
    apiBase: API_BASE,
    token: '',
    me: null,
    ledgerId: '',
    ledger: null,
    /** 用户主动退出登录：登录页据此停在表单，不自动静默登录 */
    manualLogout: false
  },
  onLaunch() {
    // 清掉旧版本可能残留的自定义服务地址，统一走线上域名
    wx.removeStorageSync('apiBase')
    this.globalData.token = wx.getStorageSync('token') || ''
    this.globalData.me = wx.getStorageSync('me') || null
    this.globalData.ledgerId = wx.getStorageSync('currentLedgerId') || ''
    this.globalData.manualLogout = !!wx.getStorageSync('manualLogout')
  },
  setLogin(token, me) {
    this.globalData.token = token
    this.globalData.me = me
    this.globalData.manualLogout = false
    wx.removeStorageSync('manualLogout')
    wx.setStorageSync('token', token)
    wx.setStorageSync('me', me || null)
  },
  markManualLogout() {
    this.globalData.manualLogout = true
    wx.setStorageSync('manualLogout', 1)
  },
  clearLogin() {
    this.globalData.token = ''
    this.globalData.me = null
    wx.removeStorageSync('token')
    wx.removeStorageSync('me')
  },
  setLedger(ledger) {
    this.globalData.ledger = ledger || null
    this.globalData.ledgerId = ledger ? ledger.id : ''
    if (ledger) wx.setStorageSync('currentLedgerId', ledger.id)
    else wx.removeStorageSync('currentLedgerId')
  }
})
