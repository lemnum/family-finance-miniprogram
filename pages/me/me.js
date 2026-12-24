const api = require('../../utils/api')
const fmt = require('../../utils/format')

Page({
  data: {
    me: null,
    displayName: '',
    editNickname: '',
    editUsername: '',
    oldPassword: '',
    newPassword: '',
    prefsOpenChain: false,
    ledgers: [],
    invites: [],
    saving: false,
    error: ''
  },
  onShow() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    this.reload()
  },
  reload() {
    const app = getApp()
    api.me().then((me) => {
      app.setLogin(app.globalData.token, me)
      this.setData({
        me: {
          username: me.username,
          nickname: me.nickname || '',
          isAdmin: !!me.isAdmin,
          hasPassword: !!me.hasPassword,
          rolesText: (me.roles || []).join('、'),
          statusText: me.status === 'active' ? '正常' : me.status
        },
        displayName: me.nickname || me.username,
        editNickname: me.nickname || '',
        editUsername: me.username,
        prefsOpenChain: !!(me.prefs && me.prefs.openReversalChainOnTap),
        error: ''
      })
      this.loadLedgers()
      this.loadInvites()
    }).catch((err) => {
      if (err.code === 2001 || err.code === 2002 || err.code === 2003) {
        wx.reLaunch({ url: '/pages/login/login' })
      } else {
        this.setData({ error: err.message || '加载失败' })
      }
    })
  },
  loadLedgers() {
    const app = getApp()
    api.ledgers().then((list) => {
      const rows = (list || []).map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        statusText: l.status === 'archived' ? '已归档（只读）' : '正常',
        isOwner: !!l.isOwner,
        roleText: l.isOwner ? '创建者' : (l.myRoleCode === 'auditor' ? '审计者' : '维护者'),
        memberCount: l.memberCount,
        current: l.id === app.globalData.ledgerId
      }))
      // 若当前未选账本但有账本，默认选第一个
      if (!app.globalData.ledgerId && list && list.length > 0) {
        app.setLedger({ id: list[0].id, name: list[0].name, status: list[0].status, isOwner: list[0].isOwner })
      }
      this.setData({ ledgers: rows })
    }).catch(fmt.toastError)
  },
  loadInvites() {
    api.ledgerInvites().then((list) => {
      const rows = (list || []).map((i) => ({
        id: i.id,
        ledgerName: i.ledgerName,
        inviterName: i.inviterName,
        presetRoleName: i.presetRoleName,
        expireText: fmt.formatTime(i.expireAt)
      }))
      this.setData({ invites: rows })
    }).catch(() => {})
  },
  onNickname(e) { this.setData({ editNickname: e.detail.value }) },
  onUsername(e) { this.setData({ editUsername: e.detail.value }) },
  saveProfile() {
    const body = {}
    if (this.data.editNickname !== (this.data.me.nickname || '')) body.nickname = this.data.editNickname.trim()
    if (this.data.editUsername !== this.data.me.username) body.username = this.data.editUsername.trim()
    if (Object.keys(body).length === 0) {
      wx.showToast({ title: '没有修改', icon: 'none' })
      return
    }
    const app = getApp()
    api.patchMe(body).then((me) => {
      app.setLogin(app.globalData.token, me)
      wx.showToast({ title: '资料已保存', icon: 'success' })
      this.reload()
    }).catch(fmt.toastError)
  },
  onOldPwd(e) { this.setData({ oldPassword: e.detail.value }) },
  onNewPwd(e) { this.setData({ newPassword: e.detail.value }) },
  savePassword() {
    if (!this.data.newPassword) return wx.showToast({ title: '请输入新密码', icon: 'none' })
    const body = { newPassword: this.data.newPassword }
    if (this.data.oldPassword) body.oldPassword = this.data.oldPassword
    api.putPassword(body).then(() => {
      wx.showToast({ title: '密码已更新', icon: 'success' })
      this.setData({ oldPassword: '', newPassword: '' })
      this.reload()
    }).catch(fmt.toastError)
  },
  togglePref(e) {
    const value = e.detail.value
    api.putPrefs({ openReversalChainOnTap: value }).then(() => {
      this.setData({ prefsOpenChain: value })
    }).catch(fmt.toastError)
  },
  switchLedger(e) {
    const id = e.currentTarget.dataset.id
    const row = this.data.ledgers.find((l) => l.id === id)
    if (!row) return
    getApp().setLedger({ id: row.id, name: row.name, status: row.status, isOwner: row.isOwner })
    wx.reLaunch({ url: '/pages/index/index' })
  },
  renameLedger(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '重命名账本',
      editable: true,
      content: name,
      placeholderText: '输入新名称（≤32 字）',
      success: (r) => {
        if (!r.confirm) return
        const nn = (r.content || '').trim()
        if (!nn || nn === name) return
        api.patchLedger(id, { name: nn }).then(() => {
          wx.showToast({ title: '已重命名', icon: 'success' })
          this.reload()
        }).catch(fmt.toastError)
      }
    })
  },
  archiveLedger(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('归档账本', '归档「' + name + '」后不可恢复，账本变为只读（仍可查看与链校验）。确认归档？', () => {
      api.archiveLedger(id).then(() => {
        wx.showToast({ title: '已归档', icon: 'none' })
        this.reload()
      }).catch(fmt.toastError)
    })
  },
  acceptInvite(e) {
    const id = e.currentTarget.dataset.id
    api.acceptLedgerInvite(id).then((res) => {
      wx.showToast({ title: '已加入账本', icon: 'success' })
      if (res && res.ledger) getApp().setLedger({ id: res.ledger.id, name: res.ledger.name, status: res.ledger.status })
      this.reload()
    }).catch(fmt.toastError)
  },
  goCreateLedger() {
    wx.navigateTo({ url: '/pages/ledger-create/ledger-create' })
  },
  goCategories() { wx.navigateTo({ url: '/pages/categories/categories' }) },
  goMembers() { wx.navigateTo({ url: '/pages/members/members' }) },
  goAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }) },
  logout() {
    fmt.confirmThen('退出登录', '将清除本地登录态（token）。', () => {
      getApp().clearLogin()
      getApp().markManualLogout()
      wx.reLaunch({ url: '/pages/login/login' })
    })
  }
})
