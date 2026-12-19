const api = require('../../utils/api')
const fmt = require('../../utils/format')

const INVITEE_TYPES = ['phone', 'username']

Page({
  data: {
    ledgerId: '',
    isOwner: false,
    archived: false,
    ledgerName: '',
    members: [],
    roleCodes: [],
    roleNames: [],
    roles: [],
    invites: [],
    inviteeTypeLabels: ['手机号', '用户名'],
    inviteeTypeIndex: 0,
    inviteeValue: '',
    presetRoleIndex: 0,
    ttlHours: '168',
    busy: false,
    error: ''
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
    this.setData({ ledgerId: app.globalData.ledgerId, error: '' })
    this.loadLedger()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        isOwner: !!l.isOwner,
        archived: l.status === 'archived',
        ledgerName: l.name
      })
      this.loadRoles()
      this.loadMembers()
      if (l.isOwner) this.loadInvites()
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  loadMembers() {
    api.members(this.data.ledgerId, 'active').then((list) => {
      const roleCodes = this.data.roleCodes
      const rows = (list || []).map((m) => ({
        id: m.id,
        userId: m.userId,
        username: m.username,
        displayName: m.nickname ? m.nickname + '（' + m.username + '）' : m.username,
        roleCode: m.roleCode,
        roleName: m.roleName,
        roleIndex: Math.max(0, roleCodes.indexOf(m.roleCode)),
        isOwner: !!m.isOwner,
        statusText: m.status === 'active' ? '正常' : m.status,
        remark: m.remark || ''
      }))
      this.setData({ members: rows })
    }).catch(fmt.toastError)
  },
  loadRoles() {
    api.roles(this.data.ledgerId).then((res) => {
      const raw = (res && res.roles) || []
      const roles = raw.map((r) => ({
        roleCode: r.roleCode,
        roleName: r.roleName,
        permissions: (r.permissions || []).map((p) => ({
          permCode: p.permCode,
          permLabel: fmt.LEDGER_PERM_LABEL[p.permCode] || p.permCode,
          allow: !!p.allow,
          locked: r.roleCode === 'auditor'
        }))
      }))
      const roleCodes = raw.map((r) => r.roleCode)
      const roleNames = raw.map((r) => r.roleName)
      this.setData({ roles, roleCodes, roleNames })
      // 角色列表到位后重算成员的 roleIndex
      const members = this.data.members.map((m) => Object.assign({}, m, {
        roleIndex: Math.max(0, roleCodes.indexOf(m.roleCode))
      }))
      this.setData({ members })
    }).catch(fmt.toastError)
  },
  loadInvites() {
    api.ledgerInvitesOf(this.data.ledgerId, 'all').then((list) => {
      const rows = (list || []).map((i) => ({
        id: i.id,
        inviteeType: i.inviteeType,
        inviteeLabel: (i.inviteeType === 'phone' ? '手机号 ' : '用户名 ') + i.inviteeValue,
        presetRoleName: i.presetRoleName || i.presetRoleCode,
        status: i.status,
        statusText: i.status === 'pending' ? (i.expired ? '已过期' : '待接受') : (i.status === 'accepted' ? '已接受' : (i.status === 'revoked' ? '已撤销' : (i.status === 'expired' ? '已过期' : i.status))),
        expireText: fmt.formatTime(i.expireAt),
        canRevoke: i.status === 'pending' && !i.expired
      }))
      this.setData({ invites: rows })
    }).catch(() => {})
  },
  onMemberRoleChange(e) {
    const memberId = e.currentTarget.dataset.id
    const idx = Number(e.detail.value)
    const roleCode = this.data.roleCodes[idx]
    if (!roleCode) return
    api.patchMember(this.data.ledgerId, memberId, { roleCode }).then(() => {
      wx.showToast({ title: '角色已更新', icon: 'success' })
      this.loadMembers()
    }).catch(fmt.toastError)
  },
  removeMember(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('移除成员', '确认将「' + name + '」移出账本？历史流水快照不受影响，对方将不能再访问本账本。', () => {
      api.removeMember(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已移除', icon: 'success' })
        this.loadMembers()
      }).catch(fmt.toastError)
    })
  },
  togglePerm(e) {
    const roleCode = e.currentTarget.dataset.role
    const permCode = e.currentTarget.dataset.perm
    const allow = e.currentTarget.dataset.allow === true || e.currentTarget.dataset.allow === 'true'
    if (roleCode === 'auditor') {
      wx.showToast({ title: '审计者只读，不能授予写权限', icon: 'none' })
      return
    }
    api.putRolePermission(this.data.ledgerId, roleCode, permCode, !allow).then(() => {
      wx.showToast({ title: '权限已更新', icon: 'none' })
      this.loadRoles()
    }).catch(fmt.toastError)
  },
  onInviteeTypeChange(e) { this.setData({ inviteeTypeIndex: Number(e.detail.value) }) },
  onInviteeValue(e) { this.setData({ inviteeValue: e.detail.value, error: '' }) },
  onPresetRoleChange(e) { this.setData({ presetRoleIndex: Number(e.detail.value) }) },
  onTtlHours(e) { this.setData({ ttlHours: e.detail.value }) },
  submitInvite() {
    if (this.data.busy) return
    const value = (this.data.inviteeValue || '').trim()
    if (!value) return this.setData({ error: '请输入被邀请人的手机号或用户名' })
    const presetRoleCode = this.data.roleCodes[this.data.presetRoleIndex]
    if (!presetRoleCode) return this.setData({ error: '请选择预设角色' })
    const body = {
      inviteeType: INVITEE_TYPES[this.data.inviteeTypeIndex],
      inviteeValue: value,
      presetRoleCode
    }
    if ((this.data.ttlHours || '').trim() !== '') {
      const ttl = parseInt(this.data.ttlHours, 10)
      if (!(ttl >= 1 && ttl <= 720)) return this.setData({ error: '有效小时数需为 1–720' })
      body.ttlHours = ttl
    }
    this.setData({ busy: true, error: '' })
    api.createLedgerInvite(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '邀请已发出', icon: 'success' })
      this.setData({ busy: false, inviteeValue: '' })
      this.loadInvites()
    }).catch((err) => this.setData({ busy: false, error: err.message || '邀请失败' }))
  },
  revokeInvite(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('撤销邀请', '撤销后该邀请码/记录不能再被接受。', () => {
      api.revokeLedgerInvite(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已撤销', icon: 'none' })
        this.loadInvites()
      }).catch(fmt.toastError)
    })
  }
})
