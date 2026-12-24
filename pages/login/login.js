const api = require('../../utils/api')

const RESEND_SECONDS = 60
const INVITE_CODE_LENGTH = 8

/**
 * 登录页（对齐 baby-growth 登录页结构）：
 *   phone     手机号验证码（默认入口）：手机号既是邀请载体也是登录凭证
 *   password  用户名 + 密码
 *   invite    注册邀请码（8 位）
 *
 * 默认勾选「用本微信直接进入」：手机号/邀请码登录时把静默登录拿到的 ticket 一并提交，
 * 后端据此把当前微信（miniapp 凭证）绑定到该账号；不勾则纯手机号登录，不动绑定关系。
 */
Page({
  data: {
    /** phone | password | invite */
    mode: 'phone',

    phone: '',
    smsCode: '',
    captchaId: '',
    captchaImage: '',
    captchaCode: '',
    counting: 0,
    sending: false,

    username: '',
    password: '',
    inviteCode: '',

    /** 登录后把当前微信绑到账号上（默认勾选） */
    bindWechat: true,

    busy: false,
    error: '',
    /** 主动退出后不自动静默登录，改由用户点「用本微信直接进入」 */
    showWechatEntry: false
  },

  /** 静默登录票据：只在服务端下发时持有；过期（2006）后重新获取 */
  ticket: '',
  timer: null,

  onLoad() {
    const app = getApp()
    if (app.globalData.token) {
      api.me().then((me) => {
        app.setLogin(app.globalData.token, me)
        wx.reLaunch({ url: '/pages/index/index' })
      }).catch(() => {
        app.clearLogin()
        this.loadCaptcha()
        if (!app.globalData.manualLogout) this.refreshTicket()
      })
      return
    }
    this.loadCaptcha()
    if (app.globalData.manualLogout) {
      // 主动退出后停在表单，不自动静默登录；否则"退出"闪一下又进来了
      this.setData({ showWechatEntry: true })
      return
    }
    this.refreshTicket()
  },

  onUnload() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  },

  /** 静默登录：已有账号直接进首页；未开通则拿 ticket 供后续绑定/兑换用 */
  refreshTicket() {
    return new Promise((resolve) => {
      wx.login({
        success: (r) => {
          api.loginSilent(r.code).then((res) => {
            if (res.token) {
              this.enterIndex(res.token, res.me)
              resolve('token')
              return
            }
            this.ticket = res.ticket || ''
            resolve(this.ticket)
          }).catch(() => resolve(''))
        },
        fail: () => resolve('')
      })
    })
  },

  /** 只取 ticket，不自动进首页（登录/兑换前补齐绑定所需的票据） */
  fetchTicketOnly() {
    return new Promise((resolve) => {
      if (this.ticket) {
        resolve(this.ticket)
        return
      }
      wx.login({
        success: (r) => {
          api.loginSilent(r.code).then((res) => {
            this.ticket = res.ticket || ''
            resolve(this.ticket)
          }).catch(() => resolve(''))
        },
        fail: () => resolve('')
      })
    })
  },

  /** 主动退出后的显式微信入口 */
  doSilentLogin() {
    if (this.data.busy) return
    this.setData({ busy: true, error: '' })
    this.refreshTicket().then((result) => {
      if (result === 'token') return
      this.setData({ error: result ? '该微信尚未开通，请用手机号验证码登录，或输入注册邀请码' : '' })
      this.loadCaptcha()
    }).finally(() => this.setData({ busy: false }))
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    this.setData({ mode, error: '' })
    if (mode === 'phone' && !this.data.captchaImage) this.loadCaptcha()
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    let value = e.detail.value
    if (field === 'inviteCode') value = (value || '').trim().toUpperCase()
    this.setData({ [field]: value, error: '' })
  },

  onToggleBindWechat() {
    this.setData({ bindWechat: !this.data.bindWechat })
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

  // ---------------------------------------------------------------- 手机号验证码

  startCountdown(seconds) {
    this.setData({ counting: seconds })
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => {
      const next = this.data.counting - 1
      if (next <= 0) {
        clearInterval(this.timer)
        this.timer = null
        this.setData({ counting: 0 })
        return
      }
      this.setData({ counting: next })
    }, 1000)
  },

  doSendCode() {
    const d = this.data
    const phone = (d.phone || '').trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ error: '请输入正确的手机号' })
      return
    }
    if (d.counting > 0 || d.sending) return
    if (!d.captchaCode) {
      this.setData({ error: '请输入图形验证码' })
      return
    }
    this.setData({ sending: true, error: '' })
    const body = {
      phone,
      scene: 'login',
      captchaId: d.captchaId,
      captchaCode: d.captchaCode.trim()
    }
    if (this.ticket) body.ticket = this.ticket
    api.smsSend(body).then((res) => {
      wx.showToast({ title: '验证码已发送', icon: 'none' })
      this.startCountdown(res.resendAfterSec || RESEND_SECONDS)
      this.loadCaptcha()
    }).catch((err) => {
      if (err.code === 3003 || err.code === 3004 || err.code === 3005) {
        wx.showModal({ title: '无法发送验证码', content: err.message || '账号尚未开通', showCancel: false })
      } else {
        this.setData({ error: err.message || '验证码发送失败' })
      }
      this.loadCaptcha()
    }).finally(() => this.setData({ sending: false }))
  },

  onSubmit() {
    const d = this.data
    if (d.busy) return
    const phone = (d.phone || '').trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ error: '请输入正确的手机号' })
      return
    }
    if (!/^\d{6}$/.test((d.smsCode || '').trim())) {
      this.setData({ error: '请输入 6 位验证码' })
      return
    }
    this.setData({ busy: true, error: '' })
    const run = async () => {
      try {
        if (d.bindWechat && !this.ticket) {
          await this.fetchTicketOnly()
        }
        const body = { phone, code: d.smsCode.trim() }
        if (d.bindWechat && this.ticket) body.ticket = this.ticket
        const res = await api.loginSms(body)
        this.enterIndex(res.token, res.me)
      } catch (err) {
        if (err.code === 2006) {
          // ticket 过期：清掉，下次登录重新取
          this.ticket = ''
          this.setData({ error: err.message || '登录会话已过期，请重新获取验证码' })
        } else if (err.code === 3003) {
          wx.showModal({ title: '账号未开通', content: err.message || '该手机号尚未开通', showCancel: false })
        } else if (err.code === 3002) {
          wx.showModal({
            title: '无法绑定微信',
            content: (err.message || '该微信已绑定其他账号') + '。取消勾选「用本微信直接进入」后可以只用手机号登录。',
            showCancel: false
          })
        } else {
          this.setData({ error: err.message || '登录失败' })
        }
      } finally {
        this.setData({ busy: false })
      }
    }
    run()
  },

  // ---------------------------------------------------------------- 账号密码

  doPasswordLogin() {
    const d = this.data
    if (d.busy) return
    const username = (d.username || '').trim()
    if (!username || !d.password) {
      this.setData({ error: '请输入用户名和密码' })
      return
    }
    this.setData({ busy: true, error: '' })
    api.loginPassword(username, d.password).then((res) => {
      this.enterIndex(res.token, res.me)
    }).catch((err) => {
      if (err.code === 6004) {
        wx.showModal({ title: '尝试次数过多', content: err.message || '请稍后再试', showCancel: false })
      } else {
        this.setData({ error: err.message || '登录失败' })
      }
    }).finally(() => this.setData({ busy: false }))
  },

  // ---------------------------------------------------------------- 邀请码

  doRedeem() {
    const d = this.data
    if (d.busy) return
    const code = (d.inviteCode || '').trim().toUpperCase()
    if (code.length !== INVITE_CODE_LENGTH) {
      this.setData({ error: '请输入 ' + INVITE_CODE_LENGTH + ' 位邀请码' })
      return
    }
    this.setData({ busy: true, error: '' })
    const run = async () => {
      try {
        // 邀请码新账号要绑上当前微信才能下次直接进入
        if (!this.ticket) await this.fetchTicketOnly()
        const res = await api.redeemInvite(code, this.ticket || undefined)
        this.enterIndex(res.token, res.me)
      } catch (err) {
        if (err.code === 2006) {
          this.ticket = ''
          this.setData({ error: err.message || '登录会话已过期，请重试' })
        } else if (err.code === 5010 || err.code === 5011) {
          wx.showModal({ title: '邀请码不可用', content: err.message || '注册邀请已失效', showCancel: false })
        } else {
          this.setData({ error: err.message || '兑换失败' })
        }
      } finally {
        this.setData({ busy: false })
      }
    }
    run()
  }
})
