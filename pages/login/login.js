const api = require('../../utils/api')

Page({
  data: {
    apiBase: '',
    mode: 'password',
    username: '',
    password: '',
    inviteCode: '',
    phone: '',
    smsCode: '',
    captchaId: '',
    captchaImage: '',
    captchaCode: '',
    ticket: '',
    busy: false,
    error: ''
  },
  onLoad() {
    const app = getApp()
    const base = app.globalData.apiBase || wx.getStorageSync('apiBase') || ''
    this.setData({ apiBase: base })
    if (app.globalData.token) {
      api.me().then((me) => {
        app.setLogin(app.globalData.token, me)
        wx.reLaunch({ url: '/pages/index/index' })
      }).catch(() => {})
    }
  },
  onBaseInput(e) {
    this.setData({ apiBase: e.detail.value })
  },
  saveBase() {
    const app = getApp()
    const base = (this.data.apiBase || '').trim().replace(/\/+$/, '')
    app.globalData.apiBase = base
    wx.setStorageSync('apiBase', base)
    wx.showToast({ title: base ? '服务地址已保存' : '已清空服务地址', icon: 'none' })
  },
  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    this.setData({ mode, error: '' })
    if (mode === 'sms') this.loadCaptcha()
  },
  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value, error: '' })
  },
  enterIndex(token, me) {
    const app = getApp()
    app.setLogin(token, me)
    wx.reLaunch({ url: '/pages/index/index' })
  },
  loadCaptcha() {
    api.captcha().then((c) => {
      this.setData({ captchaId: c.captchaId, captchaImage: c.image, captchaCode: '' })
    }).catch((err) => {
      this.setData({ error: err.message || '图形验证码加载失败' })
    })
  },
  doPasswordLogin() {
    const { username, password } = this.data
    if (!username || !password) {
      this.setData({ error: '请输入用户名和密码' })
      return
    }
    this.setData({ busy: true, error: '' })
    api.loginPassword(username.trim(), password).then((res) => {
      this.enterIndex(res.token, res.me)
    }).catch((err) => {
      this.setData({ error: err.message || '登录失败' })
    }).finally(() => this.setData({ busy: false }))
  },
  doRedeem() {
    const code = (this.data.inviteCode || '').trim().toUpperCase()
    if (!code) {
      this.setData({ error: '请输入邀请码' })
      return
    }
    this.setData({ busy: true, error: '' })
    api.redeemInvite(code, this.data.ticket || undefined).then((res) => {
      this.enterIndex(res.token, res.me)
    }).catch((err) => {
      this.setData({ error: err.message || '兑换失败' })
    }).finally(() => this.setData({ busy: false }))
  },
  sendSmsCode() {
    const d = this.data
    if (!/^1\d{10}$/.test((d.phone || '').trim())) {
      this.setData({ error: '请输入 11 位手机号' })
      return
    }
    if (!d.captchaCode) {
      this.setData({ error: '请输入图形验证码' })
      return
    }
    this.setData({ busy: true, error: '' })
    const body = {
      phone: d.phone.trim(),
      scene: 'login',
      captchaId: d.captchaId,
      captchaCode: d.captchaCode
    }
    if (d.ticket) body.ticket = d.ticket
    api.smsSend(body).then((res) => {
      wx.showToast({ title: '验证码已发送，' + res.resendAfterSec + 's 后可重发', icon: 'none' })
      this.loadCaptcha()
    }).catch((err) => {
      this.setData({ error: err.message || '验证码发送失败' })
      this.loadCaptcha()
    }).finally(() => this.setData({ busy: false }))
  },
  doSmsLogin() {
    const d = this.data
    if (!/^1\d{10}$/.test((d.phone || '').trim())) {
      this.setData({ error: '请输入 11 位手机号' })
      return
    }
    if (!d.smsCode) {
      this.setData({ error: '请输入短信验证码' })
      return
    }
    const body = { phone: d.phone.trim(), code: d.smsCode.trim() }
    if (d.ticket) body.ticket = d.ticket
    this.setData({ busy: true, error: '' })
    api.loginSms(body).then((res) => {
      this.enterIndex(res.token, res.me)
    }).catch((err) => {
      this.setData({ error: err.message || '登录失败' })
    }).finally(() => this.setData({ busy: false }))
  },
  doSilentLogin() {
    this.setData({ busy: true, error: '' })
    wx.login({
      success: (r) => {
        api.loginSilent(r.code).then((res) => {
          if (res.needPhone) {
            this.setData({ ticket: res.ticket || '', mode: 'sms', error: '该微信尚未开通，请用手机号验证码登录，或使用注册邀请码' })
            this.loadCaptcha()
          } else {
            this.enterIndex(res.token, res.me)
          }
        }).catch((err) => {
          this.setData({ error: err.message || '微信登录失败' })
        }).finally(() => this.setData({ busy: false }))
      },
      fail: () => {
        this.setData({ busy: false, error: '微信登录失败' })
      }
    })
  }
})
