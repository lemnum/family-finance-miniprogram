const api = require('../../utils/api')

/**
 * 用户详情：启停账号、分配角色、看登录身份、覆盖能力额度。
 *
 * 三个判断由服务端给（isSelf / isLastActiveAdmin / status），这一页只把它们变成
 * "按钮能不能点"和一句原因说明。前端不重算：这些值随时会因别人同时操作而变，
 * 真正的拦截在服务端——按钮画灰只是别让人白点一次。
 *
 * 角色提交是**全量替换**：勾完一次提交整个集合。不做"点一下就发一个请求"，
 * 那会让"这个账号到底有哪些角色"出现中间态，而中间态就是越权窗口。
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',

    user: null,
    roles: [],
    rolesDirty: false,
    identities: [],
    capabilities: [],

    savingRoles: false,
    savingCaps: false,
    togglingStatus: false,

    /** 能力额度编辑弹层 */
    capOpen: false,
    capValue: ''
  },

  onLoad(query) {
    // 用户 id 是 ULID 字符串，别转数字
    this.userId = (query && query.id) || ''
  },

  onShow() {
    this.load()
  },

  async load() {
    if (!this.userId) {
      this.setData({ state: 'error', errorText: '页面打开方式不对，请返回重试' })
      return
    }
    try {
      const user = await api.adminUser(this.userId)
      this.setData({
        state: 'ready',
        user: decorate(user),
        roles: buildRoles(user.roles || []),
        identities: (user.identities || []).map(decorateIdentity),
        capabilities: decorateCaps(user.capabilities || [])
      })
    } catch (err) {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err.httpStatus === 403 || err.code === 3001 || err.code === 3007) {
        this.setData({ state: 'forbidden' })
        return
      }
      this.setData({ state: 'error', errorText: err.message || '加载失败' })
    }
  },

  // ------------------------------------------------------------------ 启停

  onToggleStatus() {
    const user = this.data.user
    if (!user || this.data.togglingStatus) return
    if (user.statusAction.blocked) {
      wx.showModal({ title: '不能这样做', content: user.statusAction.blockedReason, showCancel: false })
      return
    }

    const disabling = user.status !== 'disabled'
    wx.showModal({
      title: disabling ? '停用这个账号？' : '恢复这个账号？',
      content: disabling
        ? '停用后他会立刻退出登录，不能再使用任何功能。'
        : '恢复后他能正常登录，但之前已经退出，需要重新登录一次。',
      confirmText: disabling ? '停用' : '恢复',
      confirmColor: disabling ? '#e05a5a' : '#3366ff',
      success: async (res) => {
        if (!res.confirm) return
        this.setData({ togglingStatus: true })
        try {
          await api.patchUserStatus(this.userId, disabling ? 'disabled' : 'active')
          await this.load()
          wx.showToast({ title: disabling ? '已停用' : '已恢复', icon: 'none' })
        } catch (err) {
          if (isAuthError(err)) {
            wx.reLaunch({ url: '/pages/login/login' })
            return
          }
          wx.showModal({ title: '操作失败', content: err.message || '请稍后再试', showCancel: false })
        } finally {
          this.setData({ togglingStatus: false })
        }
      }
    })
  },

  // ------------------------------------------------------------------ 角色

  onToggleRole(e) {
    const user = this.data.user
    if (!user) return
    if (user.rolesLocked) {
      wx.showToast({ title: user.rolesLockedReason, icon: 'none' })
      return
    }
    const index = Number(e.currentTarget.dataset.index)
    const roles = this.data.roles.slice()
    if (!roles[index]) return
    roles[index] = Object.assign({}, roles[index], { checked: !roles[index].checked })
    this.setData({ roles, rolesDirty: isRolesDirty(roles, user.roles || []) })
  },

  async onSaveRoles() {
    const user = this.data.user
    if (!user || this.data.savingRoles) return
    if (user.rolesLocked) {
      wx.showToast({ title: user.rolesLockedReason, icon: 'none' })
      return
    }
    if (!this.data.rolesDirty) return
    const codes = this.data.roles.filter((role) => role.checked).map((role) => role.code)
    if (codes.length === 0) {
      // 服务端也会拒（1001），但先在这里拦住少一次往返
      wx.showToast({ title: '至少要留一个角色', icon: 'none' })
      return
    }
    this.setData({ savingRoles: true })
    try {
      await api.putUserRoles(this.userId, codes)
      await this.load()
      wx.showToast({ title: '已保存', icon: 'none' })
    } catch (err) {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      let title = '保存失败'
      if (err.code === 3011) title = '不能取消自己的管理员角色'
      if (err.code === 3012) title = '最后一个管理员不可降级'
      wx.showModal({ title, content: err.message || '请稍后再试', showCancel: false })
    } finally {
      this.setData({ savingRoles: false })
    }
  },

  // ------------------------------------------------------------------ 能力额度

  onOpenCapEdit() {
    const caps = this.data.capabilities
    const maxLedgers = caps.find((c) => c.capCode === 'max_ledgers')
    this.setData({
      capOpen: true,
      capValue: maxLedgers && maxLedgers.hasValue ? String(maxLedgers.capValue) : ''
    })
  },

  onCloseCapEdit() {
    this.setData({ capOpen: false })
  },

  /** 弹层内部的空处理器：挡住点击，别让它冒泡到遮罩上把弹层关掉 */
  noop() {},

  onCapInput(e) {
    this.setData({ capValue: (e.detail.value || '').trim() })
  },

  async onSaveCap() {
    if (this.data.savingCaps) return
    const raw = this.data.capValue
    if (!/^\d+$/.test(raw)) {
      wx.showToast({ title: '请输入 0 或正整数', icon: 'none' })
      return
    }
    this.setData({ savingCaps: true })
    try {
      await api.putUserCapabilities(this.userId, [{ capCode: 'max_ledgers', capValue: Number(raw) }])
      this.setData({ savingCaps: false, capOpen: false })
      await this.load()
      wx.showToast({ title: '已保存', icon: 'none' })
    } catch (err) {
      this.setData({ savingCaps: false })
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      wx.showModal({ title: '没有保存', content: err.message || '请稍后再试', showCancel: false })
    }
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.load()
  },

  onBack() {
    wx.navigateBack()
  }
})

const ROLE_LABELS = {
  ROLE_ADMIN: '系统管理员',
  ROLE_NORMAL: '普通用户'
}

const ROLE_HINTS = {
  ROLE_ADMIN: '能进管理端：启停账号、分配角色、改系统配置、发注册邀请',
  ROLE_NORMAL: '基础权限：创建账本、被邀请加入账本'
}

const STATUS_TEXT = { active: '正常', disabled: '已停用', pending: '待激活' }
const STATUS_CLASS = { active: 'active', disabled: 'disabled', pending: 'pending' }
const SOURCE_TEXT = { self: '自助注册', admin: '管理员创建', invite: '邀请注册' }
const PROVIDER_TEXT = { phone: '手机号', miniapp: '微信小程序', wechat_union: '微信开放平台' }
const CAP_TEXT = { max_ledgers: '可创建账本数' }

function buildRoles(selected) {
  return ['ROLE_ADMIN', 'ROLE_NORMAL'].map((code) => ({
    code,
    label: ROLE_LABELS[code],
    hint: ROLE_HINTS[code],
    checked: selected.indexOf(code) >= 0
  }))
}

function isRolesDirty(roles, selected) {
  return roles.some((role) => role.checked !== (selected.indexOf(role.code) >= 0))
}

/**
 * 详情加工：把服务端布尔值翻成按钮状态与原因说明。
 * 停用自己 / 动到最后一个管理员 / 待激活账号不可启停 —— 三条规则各给一句原因。
 */
function decorate(user) {
  const isSelf = Boolean(user.isSelf)
  const lastAdmin = Boolean(user.isLastActiveAdmin)

  let blocked = ''
  if (user.status === 'pending') {
    blocked = '待激活账号还不能启停：它还没有完成首次登录激活'
  } else if (isSelf) {
    blocked = '不能停用自己——停用后这个账号立刻需要重新登录，而解封的人正是你自己'
  } else if (lastAdmin && user.status === 'active') {
    blocked = '这是最后一个管理员，停用后没人能再管理系统'
  }

  const disabling = user.status !== 'disabled'
  return Object.assign({}, user, {
    statusText: STATUS_TEXT[user.status] || user.status,
    statusClass: STATUS_CLASS[user.status] || 'pending',
    sourceText: SOURCE_TEXT[user.registerSource] || user.registerSource || '',
    registeredText: formatTime(user.registeredAt),
    activatedText: user.activatedAt ? formatTime(user.activatedAt) : '还没激活',
    loginText: user.lastLoginAt ? formatTime(user.lastLoginAt) : '还没登录过',
    roleText: (user.roles || []).map((code) => ROLE_LABELS[code] || code).join('、') || '无',
    rolesLocked: isSelf,
    rolesLockedReason: isSelf ? '不能修改自己的角色' : '',
    rolesLockedNote: isSelf
      ? '自己的角色不能自己改：去掉管理员会把自己锁在门外，需要另一位管理员来改你。'
      : '',
    statusAction: {
      blocked: Boolean(blocked),
      blockedReason: blocked,
      label: user.status === 'disabled' ? '恢复使用' : '停用账号',
      danger: disabling
    }
  })
}

function decorateIdentity(i) {
  return Object.assign({}, i, {
    providerText: PROVIDER_TEXT[i.provider] || i.provider,
    verifiedText: i.verified ? '已验证' : '未验证',
    loginText: i.allowLogin ? '允许登录' : '已禁止登录',
    lastLoginText: i.lastLoginAt ? formatTime(i.lastLoginAt) : '还没用过'
  })
}

function decorateCaps(caps) {
  if (!caps.length) {
    return [{ capCode: 'max_ledgers', label: CAP_TEXT.max_ledgers, hasValue: false, valueText: '跟随默认' }]
  }
  return caps.map((c) => ({
    capCode: c.capCode,
    label: CAP_TEXT[c.capCode] || c.capCode,
    hasValue: true,
    capValue: c.capValue,
    valueText: String(c.capValue) + ' 个'
  }))
}

function formatTime(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function isAuthError(err) {
  return !!(err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003))
}
