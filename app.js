// 全局状态：基地址来自本地存储/本地配置，不写死在仓库里
App({
  globalData: {
    apiBase: '',
    token: '',
    me: null,
    ledgerId: '',
    ledger: null
  },
  onLaunch() {
    this.globalData.apiBase = wx.getStorageSync('apiBase') || ''
    this.globalData.token = wx.getStorageSync('token') || ''
    this.globalData.me = wx.getStorageSync('me') || null
    this.globalData.ledgerId = wx.getStorageSync('currentLedgerId') || ''
  },
  setLogin(token, me) {
    this.globalData.token = token
    this.globalData.me = me
    wx.setStorageSync('token', token)
    wx.setStorageSync('me', me || null)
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
