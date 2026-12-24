const api = require('../../utils/api')
const share = require('../../utils/share')

const RESEND_SECONDS = 60
const INVITE_CODE_LENGTH = 8

/**
 * 登录页（对齐 baby-growth 的登录逻辑与限制）：
 *   choose    主动退出后停在选择态，不自动静默登录
 *   phone     手机号验证码（默认入口）：手机号既是被邀请的载体也是本人凭证
 *   password  用户名 + 密码
 *   invite    注册邀请码（8 位）：仅当这个微信还没有账号时出现
 *
 * 默认勾选「用本微信直接进入」：手机号/密码登录时把静默登录拿到的 ticket 一并提交，
 * 后端据此把当前微信换绑到该账号（旧微信退出登录）；不勾则纯登录、不动绑定关系。
 * 邀请码兑换、发短信、校验验证码都必须带有效票据（ticket 10 分钟过期，过期后重新静默登录）。
 */
Page({
  data: {
    /** choose | phone | password | invite */
    mode: 'phone',
    /** 这个微信还没有账号时，才提供「邀请码」入口 */
    inviteAvailable: false,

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
    /** choose 态点「用本微信进入」或提交中 */
    busy: false,
    error: ''
  },

  /** 静默登录票据：只在服务端下发时持有；过期（2006）后重新获取 */
  ticket: '',
  timer: null,

  /** 右上角「··· → 转发给朋友」：把小程序推荐给朋友，卡片固定指向登录页 */
  onShareAppMessage() {
    return share.appShareMessage()
  },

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
      // 主动退出后停在选择态，不自动静默登录；否则「退出」闪一下又进来了
      this.setData({ mode: 'choose', inviteAvailable: true })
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

  /** 静默登录：已有账号直接进首页；未开通则拿 ticket 与 needInvite */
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
            const inviteAvailable = res.needInvite !== false
            this.setData({ inviteAvailable })
            resolve(this.ticket)
          }).catch((err) => {
            this.setData({ error: err.message || '登录失败' })
            resolve('')
          })
        },
        fail: () => {
          this.setData({ error: '微信登录失败，请重试' })
          resolve('')
        }
      })
    })
  },

  /** 只取 ticket，不自动进首页（发码/登录/兑换前补齐票据） */
  fetchTicketOnly() {
    return new Promise((resolve) => {
      if (this.ticket) {
        resolve(this.ticket)
        return
      }
      wx.login({
        success: (r) => {
          api.loginSilent(r.code).then((res) => {
            if (res.token) {
              this.enterIndex(res.token, res.me)
              resolve('')
              return
            }
            this.ticket = res.ticket || ''
            this.setData({ inviteAvailable: res.needInvite !== false })
            resolve(this.ticket)
          }).catch(() => resolve(''))
        },
        fail: () => resolve('')
      })
    })
  },

  /** choose 态：显式用本微信进入 */
  doSilentLogin() {
    if (this.data.busy) return
    this.setData({ busy: true, error: '' })
    this.refreshTicket().then((result) => {
      if (result === 'token') return
      if (result) {
        this.setData({ mode: 'phone', inviteAvailable: true })
      } else {
        this.setData({ error: '该微信尚未开通，请用手机号验证码登录，或输入注册邀请码' })
      }
    }).finally(() => this.setData({ busy: false }))
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === 'invite' && !this.data.inviteAvailable) return
    this.setData({ mode, error: '' })
    if (!this.ticket && (mode === 'phone' || mode === 'invite')) {
      this.refreshTicket()
    }
    if (mode === 'phone' && !this.data.captchaImage) this.loadCaptcha()
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    let value = e.detail.value
    if (field === 'inviteCode') value = (value || '').trim().toUpperCase()
    if (field === 'phone' || field === 'captchaCode') value = (value || '').trim()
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
    const run = async () => {
      try {
        const ticket = await this.fetchTicketOnly()
        if (!ticket) {
          this.setData({ error: '登录已超时，请重试' })
          this.loadCaptcha()
          return
        }
        const res = await api.smsSend({
          phone,
          scene: 'login',
          ticket,
          captchaId: d.captchaId,
          captchaCode: d.captchaCode.trim()
        })
        wx.showToast({ title: '验证码已发送', icon: 'none' })
        this.startCountdown(res.resendAfterSec || RESEND_SECONDS)
        // 图形验证码校验通过后仍有效：不自动换图、不清空输入，只有手点图片才刷新
      } catch (err) {
        if (err.code === 2006) {
          this.ticket = ''
          await this.refreshTicket()
          this.setData({ error: '登录已超时，已为你刷新，请重新获取' })
        } else if (err.code === 3003) {
          // 账号未开通 / 手机号未被邀请：重试不会成功，用弹窗说清楚
          wx.showModal({ title: '账号未开通', content: err.message || '这个手机号还没有被邀请，请联系管理员', showCancel: false })
        } else if (err.code === 3004 || err.code === 3005) {
          wx.showModal({ title: '无法发送验证码', content: err.message || '账号不可用', showCancel: false })
        } else if (err.code === 2007) {
          this.setData({ error: '图形验证码错误或已过期，请重新输入' })
          this.loadCaptcha()
        } else {
          this.setData({ error: err.message || '验证码发送失败' })
        }
        // 其他失败（未受邀、频控、短信通道异常等）不消耗图形验证码，保留当前图与输入
      } finally {
        this.setData({ sending: false })
      }
    }
    run()
  },

  onSubmit() {
    const d = this.data
    if (d.busy) return
    const phone = (d.phone || '').trim()
    const code = (d.smsCode || '').trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ error: '请输入正确的手机号' })
      return
    }
    if (!/^\d{6}$/.test(code)) {
      this.setData({ error: '请输入 6 位验证码' })
      return
    }
    this.setData({ busy: true, error: '' })
    const run = async () => {
      try {
        const ticket = await this.fetchTicketOnly()
        if (!ticket) return
        const res = await api.loginSms({ phone, code, ticket, bindWechat: !!d.bindWechat })
        this.enterIndex(res.token, res.me)
      } catch (err) {
        if (err.code === 2006) {
          this.ticket = ''
          await this.refreshTicket()
          wx.showToast({ title: '登录已超时，已为你刷新，请重新获取验证码', icon: 'none' })
        } else if (err.code === 2005) {
          this.setData({ error: err.message || '验证码不正确' })
        } else if (err.code === 3006) {
          // 手机号是新的、但这个微信已绑定别的账号：没有「取消勾选」可走
          wx.showModal({
            title: '无法注册',
            content: err.message || '这个微信已经绑定了别的账号，请用原来的账号打开',
            showCancel: false
          })
        } else if (err.code === 5013) {
          // 勾了绑定，但这个微信已经属于别的账号：整次登录失败，提示取消勾选
          wx.showModal({
            title: '无法绑定微信',
            content: (err.message || '这个微信已经绑定了其他账号') + '。取消勾选后可以只用手机号登录。',
            showCancel: false
          })
        } else if (err.code === 3003 || err.code === 3005 || err.code === 3004) {
          wx.showModal({ title: '无法登录', content: err.message || '账号不可用', showCancel: false })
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
    const run = async () => {
      try {
        let ticket
        if (d.bindWechat) {
          ticket = await this.fetchTicketOnly()
          if (!ticket) {
            this.setData({ error: '微信授权失败，请重试或取消勾选「用本微信直接进入」' })
            return
          }
        }
        const res = await api.loginPassword(username, d.password, ticket)
        this.enterIndex(res.token, res.me)
      } catch (err) {
        if (err.code === 6004) {
          wx.showModal({ title: '尝试次数过多', content: err.message || '请 5 分钟后再试', showCancel: false })
        } else if (err.code === 5013) {
          wx.showModal({
            title: '无法绑定微信',
            content: (err.message || '这个微信已经绑定了其他账号') + '。取消勾选后可以只用密码登录。',
            showCancel: false
          })
        } else if (err.code === 3004 || err.code === 3005) {
          wx.showModal({ title: '无法登录', content: err.message || '账号不可用', showCancel: false })
        } else {
          this.setData({ error: err.message || '登录失败' })
        }
      } finally {
        this.setData({ busy: false })
      }
    }
    run()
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
        const ticket = await this.fetchTicketOnly()
        if (!ticket) return
        const res = await api.redeemInvite(code, ticket)
        this.enterIndex(res.token, res.me)
      } catch (err) {
        if (err.code === 2006) {
          this.ticket = ''
          await this.refreshTicket()
          wx.showToast({ title: '登录已超时，已为你刷新，请重试', icon: 'none' })
        } else if (err.code === 5010 || err.code === 5003) {
          wx.showModal({ title: '邀请码不可用', content: err.message || '注册邀请已失效', showCancel: false })
        } else if (err.code === 3006) {
          wx.showModal({
            title: '无法注册',
            content: err.message || '这个微信已经绑定了别的账号，请用原来的账号打开',
            showCancel: false
          })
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
