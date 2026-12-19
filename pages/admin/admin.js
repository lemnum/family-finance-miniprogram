const api = require('../../utils/api')
const fmt = require('../../utils/format')

const CHANNELS = ['code', 'phone']

Page({
  data: {
    tabs: [
      { key: 'users', label: '用户' },
      { key: 'config', label: '系统配置' },
      { key: 'invites', label: '注册邀请' },
      { key: 'logs', label: '审计日志' },
      { key: 'templates', label: '角色模板' }
    ],
    tab: 'users',
    perms: [],
    error: '',
    // users
    keyword: '',
    users: [],
    userDetail: null,
    capEdit: { userId: '', username: '', value: '' },
    // config
    configs: [],
    // registration invites
    invites: [],
    channelLabels: ['邀请码 code', '手机号 phone'],
    channelIndex: 0,
    inviteTarget: '',
    inviteTtl: '',
    inviteMaxUses: '',
    // logs
    logs: [],
    // templates
    templates: []
  },
  onLoad() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const me = app.globalData.me || {}
    this.setData({ perms: me.systemPermissions || [] })
    wx.setNavigationBarTitle({ title: '平台管理端' })
  },
  onShow() {
    if (!getApp().globalData.token) return
    api.me().then((me) => {
      getApp().setLogin(getApp().globalData.token, me)
      this.setData({ perms: me.systemPermissions || [] })
    }).catch(() => {})
    this.loadTab()
  },
  has(perm) {
    return this.data.perms.indexOf(perm) >= 0
  },
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === this.data.tab) return
    this.setData({ tab, error: '' })
    this.loadTab()
  },
  loadTab() {
    const t = this.data.tab
    if (t === 'users') this.loadUsers()
    else if (t === 'config') this.loadConfig()
    else if (t === 'invites') this.loadInvites()
    else if (t === 'logs') this.loadLogs()
    else if (t === 'templates') this.loadTemplates()
  },
  // ---------- 用户 ----------
  loadUsers() {
    api.adminUsers({ keyword: this.data.keyword || undefined, page: 1, size: 50 }).then((res) => {
      const rows = (res.items || []).map((u) => ({
        id: u.id,
        username: u.username,
        nickname: u.nickname || '',
        status: u.status,
        statusText: u.status === 'active' ? '正常' : (u.status === 'disabled' ? '已禁用' : '待激活'),
        rolesText: (u.roles || []).join('、'),
        isAdmin: !!u.isAdmin,
        registerText: u.registerSource || '',
        lastLoginText: fmt.formatTime(u.lastLoginAt),
        canToggle: u.status === 'active' || u.status === 'disabled',
        nextStatus: u.status === 'active' ? 'disabled' : 'active'
      }))
      this.setData({ users: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载用户失败' }))
  },
  onKeyword(e) { this.setData({ keyword: e.detail.value }) },
  searchUsers() { this.loadUsers() },
  buildUserDetail(d) {
    return {
      id: d.id,
      username: d.username,
      nickname: d.nickname || '',
      statusText: d.status === 'active' ? '正常' : (d.status === 'disabled' ? '已禁用' : '待激活'),
      rolesText: (d.roles || []).join('、') || '无',
      registerSource: d.registerSource || '',
      registeredAt: fmt.formatTime(d.registeredAt),
      activatedAt: d.activatedAt ? fmt.formatTime(d.activatedAt) : '',
      lastLoginAt: d.lastLoginAt ? fmt.formatTime(d.lastLoginAt) : '',
      identitiesText: (d.identities || []).map((i) => i.provider + (i.verified ? ' 已验证' : ' 未验证') + (i.allowLogin ? '' : '（禁止登录）') + (i.lastLoginAt ? ' 最近 ' + fmt.formatTime(i.lastLoginAt) : '')).join('；') || '无',
      capabilitiesText: (d.capabilities || []).map((c) => c.capCode + ' = ' + c.capValue).join('；') || '无',
      isSelf: !!d.isSelf,
      isLastActiveAdmin: !!d.isLastActiveAdmin
    }
  },
  openUserDetail(e) {
    const id = e.currentTarget.dataset.id
    api.adminUser(id).then((d) => {
      this.setData({ userDetail: this.buildUserDetail(d), error: '' })
    }).catch(fmt.toastError)
  },
  closeUserDetail() {
    this.setData({ userDetail: null })
  },
  startCapEdit(e) {
    const id = e.currentTarget.dataset.id
    const username = e.currentTarget.dataset.username
    api.adminUser(id).then((d) => {
      const cap = (d.capabilities || []).find((c) => c.capCode === 'max_ledgers')
      this.setData({
        capEdit: { userId: id, username, value: cap ? String(cap.capValue) : '' },
        error: ''
      })
    }).catch(fmt.toastError)
  },
  cancelCapEdit() {
    this.setData({ capEdit: { userId: '', username: '', value: '' } })
  },
  onCapValue(e) { this.setData({ 'capEdit.value': e.detail.value, error: '' }) },
  saveCapEdit() {
    const ce = this.data.capEdit
    if (!ce.userId) return
    const txt = (ce.value || '').trim()
    if (txt === '' || !/^-?\d+$/.test(txt)) {
      return this.setData({ error: '请输入整数（-1 表示不限；当前仅支持 max_ledgers）' })
    }
    const val = parseInt(txt, 10)
    fmt.confirmThen('覆盖用户能力', '将账号 ' + ce.username + ' 的 max_ledgers 覆盖为 ' + val + '？（V1 仅备结构、无配额消费）', () => {
      api.putUserCapabilities(ce.userId, [{ capCode: 'max_ledgers', capValue: val }]).then((d) => {
        wx.showToast({ title: '能力已更新', icon: 'success' })
        this.setData({ capEdit: { userId: '', username: '', value: '' } })
        if (this.data.userDetail && this.data.userDetail.id === d.id) {
          this.setData({ userDetail: this.buildUserDetail(d) })
        }
        this.loadUsers()
      }).catch(fmt.toastError)
    })
  },
  toggleUserStatus(e) {
    const id = e.currentTarget.dataset.id
    const next = e.currentTarget.dataset.next
    fmt.confirmThen(next === 'disabled' ? '禁用账号' : '启用账号', '确认' + (next === 'disabled' ? '禁用' : '启用') + '该账号？禁用后其登录态立即失效，不能停用自己或最后一个管理员。', () => {
      api.patchUserStatus(id, next).then(() => {
        wx.showToast({ title: '状态已更新', icon: 'success' })
        this.loadUsers()
      }).catch(fmt.toastError)
    })
  },
  toggleUserAdmin(e) {
    const id = e.currentTarget.dataset.id
    const isAdmin = e.currentTarget.dataset.admin === true || e.currentTarget.dataset.admin === 'true'
    const roles = String(e.currentTarget.dataset.roles || '').split('、').filter((x) => !!x)
    const set = []
    roles.forEach((r) => {
      if (r === 'ROLE_ADMIN' && isAdmin) return
      if (set.indexOf(r) < 0) set.push(r)
    })
    if (!isAdmin && set.indexOf('ROLE_ADMIN') < 0) set.unshift('ROLE_ADMIN')
    if (set.length === 0) set.push('ROLE_NORMAL')
    const codes = set
    fmt.confirmThen('调整系统角色', isAdmin ? '确认移除该账号的 ROLE_ADMIN？不能取消自己的管理员角色，也不能移除最后一个管理员。' : '确认授予该账号 ROLE_ADMIN？', () => {
      api.putUserRoles(id, codes).then(() => {
        wx.showToast({ title: '角色已更新', icon: 'success' })
        this.loadUsers()
      }).catch(fmt.toastError)
    })
  },
  // ---------- 配置 ----------
  loadConfig() {
    api.adminConfig().then((list) => {
      const rows = (list || []).map((c) => ({
        key: c.key,
        value: c.value,
        editValue: c.value,
        valueType: c.valueType,
        remark: c.remark || '',
        editableBy: (c.editableBy || []).join('、')
      }))
      this.setData({ configs: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载配置失败' }))
  },
  onConfigInput(e) {
    const idx = Number(e.currentTarget.dataset.index)
    this.setData({ ['configs[' + idx + '].editValue']: e.detail.value })
  },
  saveConfig(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const row = this.data.configs[idx]
    if (!row) return
    api.putAdminConfig(row.key, row.editValue).then(() => {
      wx.showToast({ title: '已保存', icon: 'success' })
      this.loadConfig()
    }).catch(fmt.toastError)
  },
  // ---------- 注册邀请 ----------
  loadInvites() {
    api.regInvites({ page: 1, size: 50 }).then((res) => {
      const rows = (res.items || []).map((i) => ({
        id: i.id,
        code: i.code,
        channelText: i.channel === 'code' ? '邀请码' : '手机号',
        targetValue: i.targetValue || '',
        usesText: i.usedCount + ' / ' + i.maxUses,
        remainingUses: i.remainingUses,
        statusText: i.status === 'pending' ? (i.expired ? '已过期' : '待使用') : (i.status === 'revoked' ? '已撤销' : (i.status === 'exhausted' ? '已用完' : i.status)),
        expireText: fmt.formatTime(i.expireAt),
        canRevoke: i.status === 'pending' && !i.expired
      }))
      this.setData({ invites: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载邀请失败' }))
  },
  onChannel(e) { this.setData({ channelIndex: Number(e.detail.value) }) },
  onInviteTarget(e) { this.setData({ inviteTarget: e.detail.value }) },
  onInviteTtl(e) { this.setData({ inviteTtl: e.detail.value }) },
  onInviteMaxUses(e) { this.setData({ inviteMaxUses: e.detail.value }) },
  createInvite() {
    const channel = CHANNELS[this.data.channelIndex]
    const body = {}
    if (channel === 'phone') {
      const tv = (this.data.inviteTarget || '').trim()
      if (!tv) return this.setData({ error: '手机号邀请需填写 11 位手机号' })
      body.channel = 'phone'
      body.targetValue = tv
    } else {
      body.channel = 'code'
      body.targetValue = null
    }
    if ((this.data.inviteTtl || '').trim() !== '') {
      const ttl = parseInt(this.data.inviteTtl, 10)
      if (!(ttl >= 1 && ttl <= 720)) return this.setData({ error: '有效小时数需为 1–720' })
      body.ttlHours = ttl
    }
    if ((this.data.inviteMaxUses || '').trim() !== '') {
      const mu = parseInt(this.data.inviteMaxUses, 10)
      if (!(mu >= 1 && mu <= 50)) return this.setData({ error: '可使用次数需为 1–50' })
      body.maxUses = mu
    }
    api.createRegInvite(body).then((res) => {
      wx.showModal({ title: '注册邀请已创建', content: '邀请码：' + res.code + (res.targetValue ? '（手机号 ' + res.targetValue + '）' : ''), showCancel: false })
      this.setData({ inviteTarget: '', error: '' })
      this.loadInvites()
    }).catch((err) => this.setData({ error: err.message || '创建失败' }))
  },
  revokeInvite(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('撤销注册邀请', '撤销后该邀请不能再用于注册。', () => {
      api.revokeRegInvite(id).then(() => {
        wx.showToast({ title: '已撤销', icon: 'none' })
        this.loadInvites()
      }).catch(fmt.toastError)
    })
  },
  // ---------- 日志 ----------
  loadLogs() {
    api.adminLogs({ page: 1, size: 30 }).then((res) => {
      const rows = (res.items || []).map((l) => ({
        id: l.id,
        action: l.action,
        targetText: (l.targetType || '') + (l.targetId ? ' · ' + l.targetId : ''),
        operatorUserId: l.operatorUserId,
        createdText: fmt.formatTime(l.createdAt),
        beforeText: l.before ? JSON.stringify(l.before) : '',
        afterText: l.after ? JSON.stringify(l.after) : ''
      }))
      this.setData({ logs: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载日志失败' }))
  },
  // ---------- 角色模板 ----------
  loadTemplates() {
    api.roleTemplates().then((res) => {
      const roles = ((res && res.roles) || []).map((r) => ({
        roleCode: r.roleCode,
        roleName: r.roleName,
        permissions: (r.permissions || []).map((p) => ({
          permCode: p.permCode,
          permLabel: fmt.LEDGER_PERM_LABEL[p.permCode] || p.permCode,
          allow: !!p.allow,
          locked: r.roleCode === 'auditor'
        }))
      }))
      this.setData({ templates: roles, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载模板失败' }))
  },
  toggleTemplatePerm(e) {
    const roleCode = e.currentTarget.dataset.role
    const permCode = e.currentTarget.dataset.perm
    const allow = e.currentTarget.dataset.allow === true || e.currentTarget.dataset.allow === 'true'
    if (roleCode === 'auditor') {
      wx.showToast({ title: '审计者模板只读，恒不可授予写权限', icon: 'none' })
      return
    }
    api.putRoleTemplatePerm(roleCode, permCode, !allow).then(() => {
      wx.showToast({ title: '模板已更新（只影响之后新建的账本）', icon: 'none' })
      this.loadTemplates()
    }).catch(fmt.toastError)
  }
})
