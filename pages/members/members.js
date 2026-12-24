const api = require('../../utils/api')
const fmt = require('../../utils/format')

const PHONE = /^1[3-9]\d{9}$/
const USERNAME = /^[a-z][a-z0-9_]{3,19}$/

function firstChar(text) {
  const s = String(text || '').trim()
  return s ? s.charAt(0) : '成'
}

function isAuthError(err) {
  return !!(err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401))
}

function inviteStatus(inv) {
  const st = inv.status
  if (st === 'pending') {
    return inv.expired
      ? { text: '已过期', pillClass: 'gray' }
      : { text: '待接受', pillClass: 'warn' }
  }
  if (st === 'accepted') return { text: '已接受', pillClass: 'ok' }
  if (st === 'revoked') return { text: '已撤销', pillClass: 'gray' }
  return { text: st || '未知', pillClass: 'gray' }
}

Page({
  data: {
    state: 'loading',
    errorText: '',
    ledgerId: '',
    ledgerName: '',
    isOwner: false,
    archived: false,
    myRoleName: '',
    members: [],
    roles: [],
    roleNames: [],
    roleCodes: [],
    presetRoleIndex: 0,
    transferCandidates: [],
    invites: [],
    showMatrix: false,
    showInvite: false,
    inviteForm: { inviteeType: 'phone', inviteeValue: '', ttlHours: '168', remark: '' },
    inviteError: '',
    busy: false
  },

  onShow() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    if (!app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/index/index' })
      return
    }
    this.ledgerId = app.globalData.ledgerId
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  load() {
    const app = getApp()
    const id = this.ledgerId || app.globalData.ledgerId
    if (!id) return Promise.resolve()
    if (this.data.state !== 'ready') this.setData({ state: 'loading', errorText: '' })
    const me = app.globalData.me || {}
    return api.ledger(id).then((ledger) => {
      const owner = !!ledger.isOwner
      const invitesTask = owner ? api.ledgerInvitesOf(id, 'all').catch(() => []) : Promise.resolve([])
      return Promise.all([api.members(id, 'active'), api.roles(id), invitesTask]).then(([members, rolesRes, invites]) => {
        const rawRoles = (rolesRes && rolesRes.roles) || []
        const roles = rawRoles.map((r) => ({
          roleCode: r.roleCode,
          roleName: r.roleName,
          locked: r.roleCode === 'auditor',
          permissions: (r.permissions || []).map((p) => ({
            permCode: p.permCode,
            permLabel: fmt.LEDGER_PERM_LABEL[p.permCode] || p.permCode,
            allow: !!p.allow
          }))
        }))
        const roleNames = rawRoles.map((r) => r.roleName)
        const roleCodes = rawRoles.map((r) => r.roleCode)
        const myRole = rawRoles.find((r) => r.roleCode === ledger.myRoleCode)

        const rows = (members || []).map((m) => ({
          id: m.id,
          userId: m.userId,
          displayName: m.nickname || m.username || '成员',
          initial: firstChar(m.nickname || m.username),
          username: m.username || '',
          roleCode: m.roleCode,
          roleName: m.roleName || m.roleCode || '',
          isOwner: !!m.isOwner,
          isMe: !!me.id && m.userId === me.id,
          remark: m.remark || '',
          canRemove: !!m.canRemove,
          canRemark: !!m.canRemark
        }))
        const transferCandidates = rows.filter((m) => !m.isOwner && m.roleCode === 'maintainer')

        const inviteRows = (invites || []).map((i) => {
          const s = inviteStatus(i)
          return {
            id: i.id,
            inviteeLabel: (i.inviteeType === 'phone' ? '手机号 ' : '用户名 ') + i.inviteeValue,
            presetRoleName: i.presetRoleName || i.presetRoleCode || '',
            remark: i.remark || '',
            statusText: s.text,
            pillClass: s.pillClass,
            expireText: fmt.formatTime(i.expireAt),
            canRevoke: i.status === 'pending' && !i.expired
          }
        })

        this.setData({
          state: 'ready',
          errorText: '',
          ledgerId: id,
          ledgerName: ledger.name || '',
          isOwner: owner,
          archived: ledger.status === 'archived',
          myRoleName: owner ? '创建者' : (myRole ? myRole.roleName : '成员'),
          members: rows,
          roles,
          roleNames,
          roleCodes,
          transferCandidates,
          invites: inviteRows,
          presetRoleIndex: Math.max(0, Math.min(this.data.presetRoleIndex, Math.max(0, roleNames.length - 1)))
        })
      })
    }).catch((err) => {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err && err.code === 4001) {
        wx.reLaunch({ url: '/pages/index/index' })
        return
      }
      if (this.data.state === 'ready') {
        fmt.toastError(err)
      } else {
        this.setData({ state: 'error', errorText: (err && err.message) || '加载失败' })
      }
    })
  },

  onRetry() {
    this.setData({ state: 'loading', errorText: '' })
    this.load()
  },

  // ------------------------------------------------------------------ 成员操作

  findMember(id) {
    return this.data.members.find((m) => m.id === id)
  },

  openRemark(e) {
    const m = this.findMember(e.currentTarget.dataset.id)
    if (!m) return
    wx.showModal({
      title: '成员备注',
      editable: true,
      content: m.remark || '',
      placeholderText: '只有你能看到这个称呼（≤20 字，留空清除）',
      success: (r) => {
        if (!r.confirm) return
        const remark = (r.content || '').trim()
        if (remark.length > 20) {
          wx.showToast({ title: '备注不能超过 20 字', icon: 'none' })
          return
        }
        if (remark === m.remark) return
        api.putMemberRemark(this.data.ledgerId, m.id, remark).then(() => {
          wx.showToast({ title: remark ? '备注已保存' : '备注已清除', icon: 'success' })
          this.load()
        }).catch(fmt.toastError)
      }
    })
  },

  openRoleSheet(e) {
    const m = this.findMember(e.currentTarget.dataset.id)
    if (!m) return
    const names = this.data.roleNames
    if (!names.length) {
      wx.showToast({ title: '角色清单尚未加载', icon: 'none' })
      return
    }
    wx.showActionSheet({
      itemList: names,
      success: (res) => {
        const roleCode = this.data.roleCodes[res.tapIndex]
        if (!roleCode) return
        if (roleCode === m.roleCode) {
          wx.showToast({ title: '已是该角色', icon: 'none' })
          return
        }
        api.patchMember(this.data.ledgerId, m.id, { roleCode }).then(() => {
          wx.showToast({ title: '角色已更新', icon: 'success' })
          this.load()
        }).catch((err) => {
          fmt.toastError(err)
          this.load()
        })
      }
    })
  },

  removeMember(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '移除成员',
      content: '确认将「' + name + '」移出账本？历史流水快照不受影响，对方将不能再访问本账本；需要时可重新邀请。',
      confirmText: '移除',
      confirmColor: '#e5484d',
      success: (r) => {
        if (!r.confirm) return
        api.removeMember(this.data.ledgerId, id).then(() => {
          wx.showToast({ title: '已移除', icon: 'success' })
          this.load()
        }).catch((err) => {
          fmt.toastError(err)
          this.load()
        })
      }
    })
  },

  transferOwner(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '转让创建者',
      content: '把创建者转让给「' + name + '」？转让后你会变成普通维护者，不再能管理成员、调整角色或归档账本；操作不可撤销。',
      confirmText: '转让',
      confirmColor: '#e5484d',
      success: (r) => {
        if (!r.confirm) return
        api.transferOwner(this.data.ledgerId, id).then((ledger) => {
          const app = getApp()
          if (ledger && ledger.id) app.setLedger(ledger)
          wx.showToast({ title: '已转让创建者', icon: 'success' })
          this.load()
        }).catch((err) => {
          fmt.toastError(err)
          this.load()
        })
      }
    })
  },

  leaveLedger() {
    wx.showModal({
      title: '退出账本',
      content: '退出后你将不能再访问本账本，历史流水快照不受影响；需要创建者重新邀请才能回来。',
      confirmText: '退出',
      confirmColor: '#e5484d',
      success: (r) => {
        if (!r.confirm) return
        api.leaveLedger(this.data.ledgerId).then(() => api.ledgers()).then((list) => {
          const app = getApp()
          const rest = list || []
          if (rest.length > 0) {
            app.setLedger(rest[0])
            wx.showToast({ title: '已退出账本', icon: 'success' })
            setTimeout(() => wx.switchTab({ url: '/pages/index/index' }), 400)
          } else {
            app.setLedger(null)
            wx.showToast({ title: '已退出账本', icon: 'success' })
            setTimeout(() => wx.reLaunch({ url: '/pages/index/index' }), 400)
          }
        }).catch((err) => {
          fmt.toastError(err)
          this.load()
        })
      }
    })
  },

  goLedgers() {
    wx.navigateTo({ url: '/pages/ledgers/ledgers' })
  },

  // ------------------------------------------------------------------ 邀请

  openInvite() {
    if (this.data.archived) return
    this.setData({
      showInvite: true,
      inviteError: '',
      inviteForm: { inviteeType: 'phone', inviteeValue: '', ttlHours: '168', remark: '' }
    })
  },

  closeInvite() {
    this.setData({ showInvite: false, inviteError: '' })
  },

  pickInviteeType(e) {
    const type = e.currentTarget.dataset.type
    if (!type || type === this.data.inviteForm.inviteeType) return
    this.setData({ 'inviteForm.inviteeType': type, 'inviteForm.inviteeValue': '', inviteError: '' })
  },

  onInviteValue(e) {
    this.setData({ 'inviteForm.inviteeValue': e.detail.value, inviteError: '' })
  },

  onInviteRemark(e) {
    this.setData({ 'inviteForm.remark': e.detail.value, inviteError: '' })
  },

  onPresetRoleChange(e) {
    this.setData({ presetRoleIndex: Number(e.detail.value) })
  },

  onTtlHours(e) {
    this.setData({ 'inviteForm.ttlHours': e.detail.value })
  },

  submitInvite() {
    if (this.data.busy) return
    const form = this.data.inviteForm
    const value = (form.inviteeValue || '').trim()
    if (!value) {
      this.setData({ inviteError: form.inviteeType === 'phone' ? '请输入对方手机号' : '请输入对方用户名' })
      return
    }
    if (form.inviteeType === 'phone' && !PHONE.test(value)) {
      this.setData({ inviteError: '手机号格式不正确（11 位）' })
      return
    }
    if (form.inviteeType === 'username' && !USERNAME.test(value.toLowerCase())) {
      this.setData({ inviteError: '用户名需 4–20 位小写字母/数字/下划线，字母开头' })
      return
    }
    const presetRoleCode = this.data.roleCodes[this.data.presetRoleIndex]
    if (!presetRoleCode) {
      this.setData({ inviteError: '请选择预设角色' })
      return
    }
    const remark = (form.remark || '').trim()
    if (remark.length > 20) {
      this.setData({ inviteError: '成员备注不能超过 20 字' })
      return
    }
    const body = {
      inviteeType: form.inviteeType,
      inviteeValue: form.inviteeType === 'username' ? value.toLowerCase() : value,
      presetRoleCode
    }
    if (remark) body.remark = remark
    const ttlTxt = (form.ttlHours || '').trim()
    if (ttlTxt !== '') {
      const ttl = parseInt(ttlTxt, 10)
      if (!(ttl >= 1 && ttl <= 720)) {
        this.setData({ inviteError: '有效小时数需为 1–720' })
        return
      }
      body.ttlHours = ttl
    }
    this.setData({ busy: true, inviteError: '' })
    api.createLedgerInvite(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '邀请已发出', icon: 'success' })
      this.setData({ busy: false, showInvite: false })
      this.load()
    }).catch((err) => {
      this.setData({ busy: false, inviteError: (err && err.message) || '邀请失败' })
    })
  },

  revokeInvite(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '撤销邀请',
      content: '撤销后这条邀请不能再被接受。',
      confirmText: '撤销',
      confirmColor: '#e5484d',
      success: (r) => {
        if (!r.confirm) return
        api.revokeLedgerInvite(this.data.ledgerId, id).then(() => {
          wx.showToast({ title: '已撤销', icon: 'none' })
          this.load()
        }).catch((err) => {
          fmt.toastError(err)
          this.load()
        })
      }
    })
  },

  // ------------------------------------------------------------------ 角色权限矩阵

  toggleMatrix() {
    this.setData({ showMatrix: !this.data.showMatrix })
  },

  togglePerm(e) {
    const roleCode = e.currentTarget.dataset.role
    const permCode = e.currentTarget.dataset.perm
    const allow = !!e.detail.value
    const reload = () => this.load()
    if (roleCode === 'auditor') {
      wx.showToast({ title: '审计者只读，不能授予写权限', icon: 'none' })
      reload()
      return
    }
    if (!this.data.isOwner || this.data.archived) {
      wx.showToast({ title: '仅创建者可调整权限矩阵', icon: 'none' })
      reload()
      return
    }
    api.putRolePermission(this.data.ledgerId, roleCode, permCode, allow).then(() => {
      wx.showToast({ title: allow ? '已开启权限' : '已关闭权限', icon: 'none' })
      reload()
    }).catch((err) => {
      fmt.toastError(err)
      reload()
    })
  }
})
