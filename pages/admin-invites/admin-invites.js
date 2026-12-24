const api = require('../../utils/api')

/** 状态筛选：全部 / 待使用 / 已撤销（status 由后端 listRegInvites 校验） */
const STATUS_TABS = [
  { value: '', label: '全部' },
  { value: 'pending', label: '待使用' },
  { value: 'revoked', label: '已撤销' }
]

/** 三档预设：日常发一个、给一家人发一组、对方不方便马上注册时 */
const PRESETS = [
  { ttlHours: 24, maxUses: 1, label: '24 小时 · 1 次', desc: '最常用：给一个人发' },
  { ttlHours: 24, maxUses: 5, label: '24 小时 · 5 次', desc: '给一家人发，一天内用完' },
  { ttlHours: 72, maxUses: 1, label: '3 天 · 1 次', desc: '对方不方便马上注册时' }
]

/**
 * 注册邀请（管理端二级页）。从管理员专区的入口进来。
 *
 * 这一页必须讲清一件事：**邀请只管"能不能成为用户"，不管"进哪个账本"**。
 * 对方拿着码（或用自己的手机号）注册完还没有任何账本，要家人再邀请一次才算进来。
 *
 * 邀请有两种载体：
 *   - 邀请码：生成 8 位码，口头念或截图发给对方；
 *   - 手机号：填对方的号码，对方在登录页用这个号收短信进来。
 * 手机号不是"允许自助注册"的开关——没被邀请的号，连验证码都收不到（后端回 3003）。
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',

    statusTabs: STATUS_TABS,
    /** '' 全部 | pending | revoked */
    status: '',

    list: [],
    page: 1,
    size: 20,
    total: 0,
    hasMore: false,
    loadingMore: false,

    /** 刚生成的那条：单独放大显示，方便直接念给对方或核对号码 */
    latest: null,

    creating: false,
    revokingId: '',

    /** 生成选项（底部弹层） */
    sheetOpen: false,
    /** code | phone */
    channel: 'code',
    targetPhone: ''
  },

  onShow() {
    this.reload()
  },

  onPullDownRefresh() {
    this.reload().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loadingMore) {
      this.load(this.data.page + 1)
    }
  },

  reload() {
    return this.load(1)
  },

  async load(page) {
    const first = page === 1
    this.setData({
      state: first && !this.data.list.length ? 'loading' : this.data.state,
      errorText: '',
      loadingMore: !first
    })
    try {
      const data = await api.regInvites({
        status: this.data.status,
        page,
        size: this.data.size
      })
      const rows = (data.items || []).map(decorate)
      const total = data.total || 0
      const list = first ? rows : this.data.list.concat(rows)
      this.setData({
        state: 'ready',
        list,
        page,
        total,
        hasMore: list.length < total,
        loadingMore: false
      })
    } catch (err) {
      this.setData({ loadingMore: false })
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err.httpStatus === 403 || err.code === 3001 || err.code === 3007) {
        this.setData({ state: 'forbidden' })
        return
      }
      if (first) {
        this.setData({ state: 'error', errorText: err.message || '加载失败' })
      } else {
        wx.showToast({ title: err.message || '加载失败', icon: 'none' })
      }
    }
  },

  onSelectStatus(e) {
    const status = e.currentTarget.dataset.status || ''
    if (status === this.data.status) return
    this.setData({ status })
    this.reload()
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.reload()
  },

  onBack() {
    wx.navigateBack()
  },

  // ------------------------------------------------------------------ 生成

  onOpenSheet() {
    if (this.data.creating) return
    this.setData({ sheetOpen: true })
  },

  onCloseSheet() {
    this.setData({ sheetOpen: false })
  },

  /** 切载体。切回邀请码时清掉号码——不然"看着是码、实际带着上次的号码"会提交出去 */
  onSelectChannel(e) {
    const channel = e.currentTarget.dataset.channel
    if (channel !== 'code' && channel !== 'phone') return
    this.setData(channel === 'code' ? { channel, targetPhone: '' } : { channel })
  },

  /** 弹层内部的空处理器：挡住点击，别让它冒泡到遮罩上把弹层关掉 */
  noop() {},

  onPhoneInput(e) {
    this.setData({ targetPhone: (e.detail.value || '').trim() })
  },

  /**
   * 三档预设，不做自由输入。
   * 让管理员自己填小时数，只会填出 720 小时的一次性码——那不是灵活，是没人算得清什么时候失效。
   */
  async onCreate(e) {
    const preset = PRESETS[Number(e.currentTarget.dataset.index)] || PRESETS[0]
    if (this.data.creating) return
    const { channel, targetPhone } = this.data
    if (channel === 'phone' && !/^1[3-9]\d{9}$/.test(targetPhone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' })
      return
    }

    this.setData({ creating: true, sheetOpen: false })
    wx.showLoading({ title: '生成中', mask: true })
    try {
      const invite = await api.createRegInvite({
        channel,
        targetValue: channel === 'phone' ? targetPhone : undefined,
        ttlHours: preset.ttlHours,
        maxUses: preset.maxUses
      })
      wx.hideLoading()
      this.setData({ latest: decorate(invite), targetPhone: '' })
      await this.reload()
    } catch (err) {
      wx.hideLoading()
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      let title = '生成失败'
      if (err.code === 1030) title = '该邀请方式暂未开放'
      wx.showModal({ title, content: err.message || '请稍后再试', showCancel: false })
    } finally {
      this.setData({ creating: false })
    }
  },

  onCopy() {
    const latest = this.data.latest
    // phone 渠道没有码可复制：对方只需要用自己的号登录
    if (!latest || latest.isPhone) return
    wx.setClipboardData({
      data: latest.code,
      success: () => wx.showToast({ title: '已复制，发给对方即可', icon: 'none' })
    })
  },

  // ------------------------------------------------------------------ 撤销

  /**
   * 撤销。只有服务端算出的 usable 为真时才画这个按钮——
   * 已用完/已撤销/已过期的码点了必然报错，而"点了报错"会让人以为是网络问题，反复点。
   */
  onRevoke(e) {
    const { id, display } = e.currentTarget.dataset
    if (!id || this.data.revokingId) return
    wx.showModal({
      title: '撤销这条邀请？',
      content: display + ' 撤销后立即失效，已经用它注册的人不受影响。',
      confirmText: '撤销',
      confirmColor: '#e05a5a',
      success: async (res) => {
        if (!res.confirm) return
        this.setData({ revokingId: id })
        try {
          await api.revokeRegInvite(id)
          const list = this.data.list.map((item) => (item.id === id
            ? Object.assign({}, item, { status: 'revoked', usable: false, statusText: '已撤销' })
            : item))
          this.setData({ list })
        } catch (err) {
          if (err.code === 5010) {
            await this.reload()
            wx.showModal({ title: '已经失效了', content: err.message, showCancel: false })
            return
          }
          wx.showToast({ title: err.message || '撤销失败', icon: 'none' })
        } finally {
          this.setData({ revokingId: '' })
        }
      }
    })
  }
})

/**
 * 列表项加工：把服务端的 status / expired / usable 翻成人话。
 * 不要拿本地时间去比 expireAt——手机时间不准会把过期码显示成"待使用"。
 */
function decorate(item) {
  const used = item.usedCount || 0
  const max = item.maxUses || 1
  let statusText = '待使用'
  if (item.status === 'revoked') {
    statusText = '已撤销'
  } else if (item.expired) {
    statusText = '已过期'
  } else if (used >= max) {
    statusText = '已用完'
  }
  const isPhone = item.channel === 'phone'
  return Object.assign({}, item, {
    isPhone,
    channelText: isPhone ? '手机号邀请' : '邀请码',
    display: isPhone ? maskPhone(item.targetValue) : item.code,
    statusText,
    usable: Boolean(item.usable),
    usageText: used + '/' + max,
    expireText: formatTime(item.expireAt),
    createdText: formatTime(item.createdAt)
  })
}

/** 138****8000：列表常被截图转发，号码不必整串出现在一屏里（刚生成的那条显示全号，方便核对） */
function maskPhone(phone) {
  if (!phone || phone.length < 7) return phone || ''
  return phone.slice(0, 3) + '****' + phone.slice(-4)
}

function formatTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function isAuthError(err) {
  return !!(err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003))
}
