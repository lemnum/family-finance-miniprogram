const api = require('../../utils/api')
const fmt = require('../../utils/format')

const TYPES = ['bank', 'credit_card', 'cash', 'third_party', 'other']

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    accounts: [],
    showCreate: false,
    typeLabels: TYPES.map((t) => fmt.ACCOUNT_TYPE_LABEL[t]),
    typeIndex: 0,
    form: { name: '', tailNo: '', creditLimit: '', openingAmount: '', openingDate: '', remark: '' },
    opening: { accountId: '', accountName: '', amount: '', businessDate: '' },
    editing: { accountId: '', type: '', isCredit: false, name: '', tailNo: '', creditLimit: '', remark: '' },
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
    this.setData({ ledgerId: app.globalData.ledgerId, opening: Object.assign({}, this.data.opening, { businessDate: fmt.today() }) })
    this.loadLedger()
    this.load()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('account.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  load() {
    api.accounts(this.data.ledgerId).then((list) => {
      const rows = (list || []).map((a) => ({
        id: a.id,
        name: a.name,
        typeText: fmt.ACCOUNT_TYPE_LABEL[a.type] || a.type,
        tailNo: a.tailNo || '',
        balanceText: fmt.fenToYuan(a.balance),
        negative: Number(a.balance) < 0,
        status: a.status,
        statusText: a.status === 'active' ? '启用' : (a.status === 'disabled' ? '禁用' : '已删除'),
        creditLimitText: a.creditLimit === null || a.creditLimit === undefined ? '' : fmt.fenToYuan(a.creditLimit),
        hasOpening: a.hasOpening,
        remark: a.remark || ''
      }))
      this.setData({ accounts: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  toggleCreate() {
    this.setData({ showCreate: !this.data.showCreate, error: '' })
  },
  onFormInput(e) {
    const key = e.currentTarget.dataset.key
    this.setData({ ['form.' + key]: e.detail.value, error: '' })
  },
  onTypeChange(e) {
    this.setData({ typeIndex: Number(e.detail.value), error: '' })
  },
  onOpeningAmount(e) {
    this.setData({ 'form.openingAmount': e.detail.value })
  },
  onOpeningDate(e) {
    this.setData({ 'form.openingDate': e.detail.value })
  },
  onRemark(e) {
    this.setData({ 'form.remark': e.detail.value })
  },
  submitCreate() {
    if (this.data.busy) return
    const f = this.data.form
    const name = (f.name || '').trim()
    if (!name) {
      this.setData({ error: '请输入账户名称' })
      return
    }
    const type = TYPES[this.data.typeIndex]
    const body = { name, type, currency: 'CNY' }
    if ((f.tailNo || '').trim()) body.tailNo = f.tailNo.trim()
    if (f.remark && f.remark.trim()) body.remark = f.remark.trim()
    if (type === 'credit_card' && f.creditLimit !== '') {
      const cl = fmt.positiveFen(f.creditLimit)
      if (isNaN(cl)) {
        this.setData({ error: '信用额度格式不正确' })
        return
      }
      body.creditLimit = cl
    }
    if (f.openingAmount !== '' && Number(f.openingAmount) !== 0) {
      const oa = fmt.yuanToFen(f.openingAmount)
      if (isNaN(oa)) {
        this.setData({ error: '期初金额格式不正确' })
        return
      }
      if (oa !== 0) {
        body.openingAmount = oa
        if (f.openingDate) body.openingDate = f.openingDate
      }
    }
    this.setData({ busy: true, error: '' })
    api.createAccount(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '账户已创建', icon: 'success' })
      this.setData({
        showCreate: false,
        busy: false,
        typeIndex: 0,
        form: { name: '', tailNo: '', creditLimit: '', openingAmount: '', openingDate: '', remark: '' }
      })
      this.load()
    }).catch((err) => {
      this.setData({ busy: false, error: err.message || '创建失败' })
    })
  },
  startOpening(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    this.setData({
      opening: { accountId: id, accountName: name, amount: '', businessDate: fmt.today() },
      error: ''
    })
  },
  cancelOpening() {
    this.setData({ opening: { accountId: '', accountName: '', amount: '', businessDate: fmt.today() } })
  },
  onOpeningValue(e) {
    this.setData({ 'opening.amount': e.detail.value })
  },
  onOpeningBizDate(e) {
    this.setData({ 'opening.businessDate': e.detail.value })
  },
  submitOpening() {
    const o = this.data.opening
    const fen = fmt.yuanToFen(o.amount)
    if (!o.accountId) return
    if (isNaN(fen) || fen === 0) {
      this.setData({ error: '期初金额不能为 0，且最多两位小数' })
      return
    }
    const body = { amount: fen, businessDate: o.businessDate }
    api.accountOpening(this.data.ledgerId, o.accountId, body).then(() => {
      wx.showToast({ title: '期初已录入', icon: 'success' })
      this.cancelOpening()
      this.load()
    }).catch((err) => this.setData({ error: err.message || '录入失败' }))
  },
  toggleStatus(e) {
    const id = e.currentTarget.dataset.id
    const status = e.currentTarget.dataset.status
    const next = status === 'active' ? 'disabled' : 'active'
    api.patchAccount(this.data.ledgerId, id, { status: next }).then(() => {
      wx.showToast({ title: next === 'disabled' ? '已禁用' : '已恢复', icon: 'none' })
      this.load()
    }).catch(fmt.toastError)
  },
  removeAccount(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('删除账户', '删除前要求账户余额为 0；信用卡有欠款需先还清或只做禁用。确认删除「' + name + '」？', () => {
      api.deleteAccount(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已删除', icon: 'success' })
        this.load()
      }).catch(fmt.toastError)
    })
  },
  startEdit(e) {
    const id = e.currentTarget.dataset.id
    api.account(this.data.ledgerId, id).then((a) => {
      this.setData({
        editing: {
          accountId: a.id,
          type: a.type,
          isCredit: a.type === 'credit_card',
          name: a.name || '',
          tailNo: a.tailNo || '',
          creditLimit: a.creditLimit === null || a.creditLimit === undefined ? '' : fmt.fenToYuan(a.creditLimit),
          remark: a.remark || ''
        },
        error: ''
      })
    }).catch(fmt.toastError)
  },
  cancelEdit() {
    this.setData({ editing: { accountId: '', type: '', isCredit: false, name: '', tailNo: '', creditLimit: '', remark: '' } })
  },
  onEditInput(e) {
    this.setData({ ['editing.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  saveEdit() {
    if (this.data.busy) return
    const ed = this.data.editing
    if (!ed.accountId) return
    const name = (ed.name || '').trim()
    if (!name) return this.setData({ error: '请输入账户名称' })
    const tailNo = (ed.tailNo || '').trim()
    if (tailNo && !/^\d{4}$/.test(tailNo)) return this.setData({ error: '尾号须为 4 位数字，或留空清除' })
    const body = {
      name,
      tailNo: tailNo || null,
      remark: (ed.remark || '').trim() || null
    }
    if (ed.isCredit) {
      const clTxt = (ed.creditLimit || '').trim()
      if (clTxt === '') {
        body.creditLimit = null
      } else {
        const cl = fmt.positiveFen(clTxt)
        if (isNaN(cl)) return this.setData({ error: '信用额度格式不正确' })
        body.creditLimit = cl
      }
    }
    this.setData({ busy: true, error: '' })
    api.patchAccount(this.data.ledgerId, ed.accountId, body).then(() => {
      wx.showToast({ title: '账户已更新', icon: 'success' })
      this.setData({ busy: false })
      this.cancelEdit()
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },
  goAdjust() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=adjustment' })
  },
  goOpening() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=opening' })
  }
})
