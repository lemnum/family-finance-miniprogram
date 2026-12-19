const api = require('../../utils/api')
const fmt = require('../../utils/format')

const TYPES = ['mortgage', 'car_loan', 'credit_loan', 'other']
const MODES = ['opening', 'borrow']
const MODE_LABELS = ['存量贷款（登记期初负债）', '新借入（放款入账户）']

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    rows: [],
    accountLabels: ['不关联账户'],
    accountIds: [''],
    ownerLabels: ['不指定归属人'],
    ownerIds: [''],
    showCreate: false,
    typeLabels: TYPES.map((t) => fmt.LIABILITY_TYPE_LABEL[t]),
    typeIndex: 0,
    modeLabels: MODE_LABELS,
    modeIndex: 0,
    accountIndex: 0,
    form: { name: '', principal: '', startDate: '', endDate: '', remark: '' },
    edit: { liabilityId: '', name: '', typeIndex: 0, accountIndex: 0, ownerIndex: 0, startDate: '', endDate: '', remark: '' },
    today: fmt.today(),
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
    this.setData({ ledgerId: app.globalData.ledgerId })
    this.loadLedger()
    this.loadOptions()
    this.load()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('liability.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  loadOptions() {
    const id = this.data.ledgerId
    Promise.all([api.accounts(id), api.members(id, 'active')]).then(([list, members]) => {
      const active = (list || []).filter((a) => a.status === 'active')
      const memberList = members || []
      this.setData({
        accountLabels: ['不关联账户'].concat(active.map((a) => a.name + (a.tailNo ? '（' + a.tailNo + '）' : ''))),
        accountIds: [''].concat(active.map((a) => a.id)),
        ownerLabels: ['不指定归属人'].concat(memberList.map((m) => m.nickname || m.username)),
        ownerIds: [''].concat(memberList.map((m) => m.userId))
      })
      this.load()
    }).catch(fmt.toastError)
  },
  load() {
    api.liabilities(this.data.ledgerId, 'all').then((list) => {
      const rows = (list || []).map((l) => ({
        id: l.id,
        name: l.name,
        typeText: fmt.LIABILITY_TYPE_LABEL[l.liabilityType] || l.liabilityType,
        initialText: fmt.fenToYuan(l.initialPrincipal),
        remainingText: fmt.fenToYuan(l.remainingPrincipal),
        remaining: l.remainingPrincipal,
        status: l.status,
        statusText: l.status === 'settled' ? '已结清' : '进行中',
        startDate: l.startDate || '',
        endDate: l.endDate || '',
        remark: l.remark || ''
      }))
      this.setData({ rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  toggleCreate() {
    this.setData({ showCreate: !this.data.showCreate, error: '' })
  },
  onFormInput(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  onTypeChange(e) { this.setData({ typeIndex: Number(e.detail.value) }) },
  onModeChange(e) { this.setData({ modeIndex: Number(e.detail.value) }) },
  onAccountChange(e) { this.setData({ accountIndex: Number(e.detail.value) }) },
  onStartDate(e) { this.setData({ 'form.startDate': e.detail.value }) },
  onEndDate(e) { this.setData({ 'form.endDate': e.detail.value }) },
  submitCreate() {
    if (this.data.busy) return
    const f = this.data.form
    const name = (f.name || '').trim()
    if (!name) return this.setData({ error: '请输入负债名称' })
    const principal = fmt.positiveFen(f.principal)
    if (isNaN(principal)) return this.setData({ error: '本金需大于 0' })
    const mode = MODES[this.data.modeIndex]
    const accountId = this.data.accountIds[this.data.accountIndex]
    if (mode === 'borrow' && !accountId) return this.setData({ error: '新借入必须选择放款入账账户' })
    const body = {
      name,
      liabilityType: TYPES[this.data.typeIndex],
      principal,
      mode,
      businessDate: fmt.today()
    }
    if (accountId) body.accountId = accountId
    if (f.startDate) body.startDate = f.startDate
    if (f.endDate) body.endDate = f.endDate
    if ((f.remark || '').trim()) body.remark = f.remark.trim()
    this.setData({ busy: true, error: '' })
    api.createLiability(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '负债已登记', icon: 'success' })
      this.setData({
        busy: false, showCreate: false, typeIndex: 0, modeIndex: 0, accountIndex: 0,
        form: { name: '', principal: '', startDate: '', endDate: '', remark: '' }
      })
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },
  startEdit(e) {
    const id = e.currentTarget.dataset.id
    api.liability(this.data.ledgerId, id).then((l) => {
      const ti = TYPES.indexOf(l.liabilityType)
      let ai = this.data.accountIds.indexOf(l.accountId || '')
      if (ai < 0) ai = 0
      let oi = this.data.ownerIds.indexOf(l.ownerUserId || '')
      if (oi < 0) oi = 0
      this.setData({
        edit: {
          liabilityId: l.id,
          name: l.name || '',
          typeIndex: ti < 0 ? 0 : ti,
          accountIndex: ai,
          ownerIndex: oi,
          startDate: l.startDate || '',
          endDate: l.endDate || '',
          remark: l.remark || ''
        },
        error: ''
      })
    }).catch(fmt.toastError)
  },
  cancelEdit() {
    this.setData({ edit: { liabilityId: '', name: '', typeIndex: 0, accountIndex: 0, ownerIndex: 0, startDate: '', endDate: '', remark: '' } })
  },
  onEditInput(e) {
    const key = e.currentTarget.dataset.key
    if (key === 'typeIndex' || key === 'accountIndex' || key === 'ownerIndex') {
      this.setData({ ['edit.' + key]: Number(e.detail.value), error: '' })
      return
    }
    this.setData({ ['edit.' + key]: e.detail.value, error: '' })
  },
  saveEdit() {
    if (this.data.busy) return
    const ed = this.data.edit
    if (!ed.liabilityId) return
    const name = (ed.name || '').trim()
    if (!name) return this.setData({ error: '请输入负债名称' })
    const dateRe = /^\d{4}-\d{2}-\d{2}$/
    const startDate = (ed.startDate || '').trim()
    const endDate = (ed.endDate || '').trim()
    if (startDate && !dateRe.test(startDate)) return this.setData({ error: '开始日格式应为 YYYY-MM-DD，或留空' })
    if (endDate && !dateRe.test(endDate)) return this.setData({ error: '结束日格式应为 YYYY-MM-DD，或留空' })
    if (startDate && endDate && endDate < startDate) return this.setData({ error: '结束日不能早于开始日' })
    const body = {
      name,
      liabilityType: TYPES[ed.typeIndex],
      accountId: this.data.accountIds[ed.accountIndex] || null,
      ownerUserId: this.data.ownerIds[ed.ownerIndex] || null,
      startDate: startDate || null,
      endDate: endDate || null,
      remark: (ed.remark || '').trim() || null
    }
    this.setData({ busy: true, error: '' })
    api.patchLiability(this.data.ledgerId, ed.liabilityId, body).then(() => {
      wx.showToast({ title: '负债已更新', icon: 'success' })
      this.setData({ busy: false })
      this.cancelEdit()
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },
  goRepay(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=expense&liabilityId=' + id })
  }
})
