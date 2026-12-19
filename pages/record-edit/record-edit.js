const api = require('../../utils/api')
const fmt = require('../../utils/format')

const TYPES = ['expense', 'income', 'refund', 'transfer', 'opening', 'adjustment']
const TYPE_TABS = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'refund', label: '退款' },
  { value: 'transfer', label: '调拨' },
  { value: 'opening', label: '期初' },
  { value: 'adjustment', label: '调整' }
]
const TRANSFER_KINDS = ['account_account', 'external_in']

Page({
  data: {
    ledgerId: '',
    editing: false,
    logicalId: '',
    type: 'expense',
    typeTabs: TYPE_TABS,
    amountYuan: '',
    businessDate: '',
    remark: '',
    categories: { income: [], expense: [] },
    categoryLabels: ['请选择类别'],
    categoryIds: [''],
    categoryIndex: 0,
    accountLabels: ['不选择账户'],
    accountIds: [''],
    fromIndex: 0,
    toIndex: 0,
    singleIndex: 0,
    openingDir: 'in',
    transferKindLabels: ['账户间调拨（转出→转入）', '外部转入 / 借入（只填转入）'],
    transferKindIndex: 0,
    tags: [],
    selectedTagIds: [],
    ownerLabels: ['公共支出'],
    ownerIds: [''],
    ownerIndex: 0,
    liabilityLabels: ['不涉及负债'],
    liabilityIds: [''],
    liabilityIndex: 0,
    principalYuan: '',
    interestYuan: '',
    expenseLabels: ['请选择原支出'],
    expenseIds: [''],
    refundOfIndex: 0,
    originalRefundText: '',
    canWrite: true,
    archived: false,
    submitted: false,
    error: ''
  },
  onLoad(query) {
    const app = getApp()
    if (!app.globalData.token || !app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const editing = !!query.logicalRecordId
    const type = TYPES.indexOf(query.type) >= 0 ? query.type : 'expense'
    this.refundOfValue = query.refundOf || ''
    this.presetLiabilityId = query.liabilityId || ''
    this._loadedRecord = false
    this.setData({
      ledgerId: app.globalData.ledgerId,
      editing,
      logicalId: query.logicalRecordId || '',
      type,
      businessDate: fmt.today()
    })
    wx.setNavigationBarTitle({ title: editing ? '修改流水' : '记一笔' })
  },
  onShow() {
    if (!this.data.ledgerId) return
    this.loadLedger()
    this.loadOptions().then(() => {
      if (this.data.editing && !this._loadedRecord) this.loadRecord()
    })
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('record.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  loadOptions() {
    const id = this.data.ledgerId
    return Promise.all([
      api.categories(id, true),
      api.accounts(id),
      api.tags(id),
      api.members(id, 'active'),
      api.liabilities(id, 'all'),
      api.records(id, { businessType: 'expense', page: 1, size: 100, scope: 'effective' })
    ]).then(([cats, accounts, tags, members, liabs, exp]) => {
      const categories = cats || { income: [], expense: [] }
      const activeAccounts = (accounts || []).filter((a) => a.status === 'active')
      const activeLiabs = (liabs || []).filter((l) => l.status === 'active')
      const memberList = members || []
      const expenses = (exp.items || [])
      const preset = {}
      if (this.presetLiabilityId) {
        const idx = activeLiabs.findIndex((l) => l.id === this.presetLiabilityId)
        if (idx >= 0) preset.liabilityIndex = idx + 1
      }
      if (this.refundOfValue && !this.data.editing) {
        const idx = expenses.findIndex((r) => r.logicalRecordId === this.refundOfValue)
        if (idx >= 0) preset.refundOfIndex = idx + 1
      }
      this.rawTags = tags || []
      this.setData(Object.assign({
        categories,
        accountLabels: ['不选择账户'].concat(activeAccounts.map((a) =>
          a.name + (a.tailNo ? '（' + a.tailNo + '）' : '') + ' · 余额 ' + fmt.fenToYuan(a.balance))),
        accountIds: [''].concat(activeAccounts.map((a) => a.id)),
        ownerLabels: ['公共支出'].concat(memberList.map((m) => m.nickname || m.username)),
        ownerIds: [''].concat(memberList.map((m) => m.userId)),
        liabilityLabels: ['不涉及负债'].concat(activeLiabs.map((l) => l.name + ' · 剩余本金 ' + fmt.fenToYuan(l.remainingPrincipal))),
        liabilityIds: [''].concat(activeLiabs.map((l) => l.id)),
        expenseLabels: ['请选择原支出'].concat(expenses.map((r) =>
          r.businessDate + ' ' + (r.categoryName || '未分类') + ' ' + fmt.fenToYuan(r.amount) + ' 元' + (r.remark ? ' ' + r.remark : ''))),
        expenseIds: [''].concat(expenses.map((r) => r.logicalRecordId)),
        tags: this.buildTags(this.data.selectedTagIds)
      }, preset), () => {
        this.refreshCategoryOptions(this.data.type)
      })
    }).catch(fmt.toastError)
  },
  buildTags(selected) {
    const set = selected || []
    return (this.rawTags || []).map((t) => ({
      id: t.id,
      name: t.name,
      checked: set.indexOf(t.id) >= 0
    }))
  },
  refreshCategoryOptions(type, selectedId) {
    if (type !== 'income' && type !== 'expense') {
      this.setData({ categoryLabels: ['该类型无需类别'], categoryIds: [''], categoryIndex: 0 })
      return
    }
    const all = fmt.flattenLeaves((this.data.categories || {})[type] || [], '', [])
    const leaves = all.filter((c) => c.status !== 'disabled' || c.id === selectedId)
    let idx = 0
    if (selectedId) {
      const i = leaves.findIndex((c) => c.id === selectedId)
      if (i >= 0) idx = i + 1
    }
    this.setData({
      categoryLabels: ['请选择类别'].concat(leaves.map((c) => c.label)),
      categoryIds: [''].concat(leaves.map((c) => c.id)),
      categoryIndex: idx
    })
  },
  loadRecord() {
    this._loadedRecord = true
    api.recordDetail(this.data.ledgerId, this.data.logicalId).then((detail) => {
      const eff = detail.effective
      if (!eff) {
        this.setData({ error: '该逻辑单已无当前有效记录（已删除），无法修改' })
        return
      }
      const selectedTagIds = (eff.tags || []).map((t) => t.id)
      const fromId = eff.fromAccount ? eff.fromAccount.id : ''
      const toId = eff.toAccount ? eff.toAccount.id : ''
      const singleId = toId || fromId
      const patch = {
        type: eff.businessType,
        amountYuan: fmt.fenToYuan(eff.amount),
        businessDate: eff.businessDate,
        remark: eff.remark || '',
        selectedTagIds,
        tags: this.buildTags(selectedTagIds),
        ownerIndex: Math.max(0, this.data.ownerIds.indexOf(eff.ownerUserId || '')),
        liabilityIndex: Math.max(0, this.data.liabilityIds.indexOf(eff.liabilityId || '')),
        principalYuan: eff.principalAmount === null || eff.principalAmount === undefined ? '' : fmt.fenToYuan(eff.principalAmount),
        interestYuan: eff.interestAmount === null || eff.interestAmount === undefined ? '' : fmt.fenToYuan(eff.interestAmount),
        fromIndex: Math.max(0, this.data.accountIds.indexOf(fromId || '')),
        toIndex: Math.max(0, this.data.accountIds.indexOf(toId || '')),
        singleIndex: Math.max(0, this.data.accountIds.indexOf(singleId || '')),
        openingDir: toId ? 'in' : 'out',
        transferKindIndex: eff.transferKind === 'external_in' ? 1 : 0,
        originalRefundText: eff.refundOf ? '原支出逻辑单：' + eff.refundOf : ''
      }
      if (eff.refundOf) this.refundOfValue = eff.refundOf
      this.setData(patch, () => {
        this.refreshCategoryOptions(eff.businessType, eff.categoryId)
      })
    }).catch((err) => this.setData({ error: err.message || '加载原记录失败' }))
  },
  switchType(e) {
    if (this.data.editing) return
    const type = e.currentTarget.dataset.type
    if (type === this.data.type) return
    this.setData({ type, error: '' })
    this.refreshCategoryOptions(type)
  },
  onAmountInput(e) { this.setData({ amountYuan: e.detail.value, error: '' }) },
  onRemarkInput(e) { this.setData({ remark: e.detail.value, error: '' }) },
  onDateChange(e) { this.setData({ businessDate: e.detail.value }) },
  onCategoryChange(e) { this.setData({ categoryIndex: Number(e.detail.value) }) },
  onFromChange(e) { this.setData({ fromIndex: Number(e.detail.value) }) },
  onToChange(e) { this.setData({ toIndex: Number(e.detail.value) }) },
  onSingleChange(e) { this.setData({ singleIndex: Number(e.detail.value) }) },
  setOpeningDir(e) { this.setData({ openingDir: e.currentTarget.dataset.dir }) },
  onTransferKindChange(e) { this.setData({ transferKindIndex: Number(e.detail.value), error: '' }) },
  onOwnerChange(e) { this.setData({ ownerIndex: Number(e.detail.value) }) },
  onLiabilityChange(e) { this.setData({ liabilityIndex: Number(e.detail.value) }) },
  onPrincipalInput(e) { this.setData({ principalYuan: e.detail.value, error: '' }) },
  onInterestInput(e) { this.setData({ interestYuan: e.detail.value, error: '' }) },
  onRefundOfChange(e) { this.setData({ refundOfIndex: Number(e.detail.value) }) },
  toggleTag(e) {
    const id = e.currentTarget.dataset.id
    const sel = this.data.selectedTagIds.slice()
    const i = sel.indexOf(id)
    if (i >= 0) sel.splice(i, 1)
    else {
      if (sel.length >= 10) {
        wx.showToast({ title: '最多选 10 个标签', icon: 'none' })
        return
      }
      sel.push(id)
    }
    this.setData({ selectedTagIds: sel, tags: this.buildTags(sel) })
  },
  goBack() {
    const pages = getCurrentPages()
    if (pages.length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/index/index' })
  },
  fail(msg) {
    this.setData({ error: msg, submitted: false })
  },
  addOwnerAndTags(body) {
    const owner = this.data.ownerIds[this.data.ownerIndex]
    if (owner) body.ownerUserId = owner
    body.tagIds = this.data.selectedTagIds.slice()
  },
  submit() {
    if (this.data.submitted) return
    const d = this.data
    const type = d.type
    const fen = fmt.positiveFen(d.amountYuan)
    if (isNaN(fen)) return this.fail('金额需大于 0，最多两位小数')
    if (!d.businessDate) return this.fail('请选择业务日期')
    const remark = (d.remark || '').trim()
    if (type === 'adjustment' && !remark) return this.fail('余额调整必须填写原因（备注）')
    const body = { businessType: type, amount: fen, businessDate: d.businessDate }
    if (remark) body.remark = remark

    if (type === 'expense') {
      const cat = d.categoryIds[d.categoryIndex]
      if (!cat) return this.fail('请选择支出类别')
      body.categoryId = cat
      const from = d.accountIds[d.fromIndex]
      if (from) body.fromAccountId = from
      const liab = d.liabilityIds[d.liabilityIndex]
      if (liab) {
        const pHas = (d.principalYuan || '').trim() !== ''
        const iHas = (d.interestYuan || '').trim() !== ''
        if (!pHas && !iHas) return this.fail('关联负债时请至少填写本金或利息一项；不记负债请选择「不涉及负债」（整笔按支出）')
        body.liabilityId = liab
        if (pHas) {
          const p = fmt.yuanToFen(d.principalYuan)
          if (isNaN(p) || p < 0) return this.fail('本金格式不正确')
          body.principalAmount = p
        }
        if (iHas) {
          const it = fmt.yuanToFen(d.interestYuan)
          if (isNaN(it) || it < 0) return this.fail('利息格式不正确')
          body.interestAmount = it
        }
        if (pHas && iHas && body.principalAmount + body.interestAmount !== fen) {
          return this.fail('本金 + 利息需等于金额；也可只填一项由系统推导')
        }
      }
      this.addOwnerAndTags(body)
    } else if (type === 'income') {
      const cat = d.categoryIds[d.categoryIndex]
      if (!cat) return this.fail('请选择收入类别')
      body.categoryId = cat
      const to = d.accountIds[d.toIndex]
      if (to) body.toAccountId = to
      this.addOwnerAndTags(body)
    } else if (type === 'refund') {
      let refundOf = this.refundOfValue
      if (!d.editing) refundOf = d.expenseIds[d.refundOfIndex]
      if (!refundOf) return this.fail('请选择要退款的原支出')
      body.refundOf = refundOf
      const to = d.accountIds[d.toIndex]
      if (to) body.toAccountId = to
      if (d.editing) this.addOwnerAndTags(body)
    } else if (type === 'transfer') {
      const kind = TRANSFER_KINDS[d.transferKindIndex]
      body.transferKind = kind
      const to = d.accountIds[d.toIndex]
      if (!to) return this.fail('请选择转入账户')
      body.toAccountId = to
      if (kind === 'account_account') {
        const from = d.accountIds[d.fromIndex]
        if (!from) return this.fail('请选择转出账户')
        if (from === to) return this.fail('转出与转入账户不能相同')
        body.fromAccountId = from
      } else {
        const liab = d.liabilityIds[d.liabilityIndex]
        if (liab) body.liabilityId = liab
      }
      this.addOwnerAndTags(body)
    } else if (type === 'opening' || type === 'adjustment') {
      const acc = d.accountIds[d.singleIndex]
      if (!acc) return this.fail('请选择账户')
      if (type === 'opening') {
        body.openingKind = 'account'
        if (d.editing) body.openingKind = 'account'
      }
      if (d.openingDir === 'in') body.toAccountId = acc
      else body.fromAccountId = acc
      this.addOwnerAndTags(body)
    }
    if (!this.data.canWrite && !this.data.editing) return this.fail('当前账号没有记账权限')
    this.setData({ submitted: true, error: '' })
    const req = d.editing
      ? api.updateRecord(d.ledgerId, d.logicalId, body)
      : api.createRecord(d.ledgerId, body)
    req.then((res) => {
      if (d.editing) {
        const shifted = res && res.periodShifted
        wx.showModal({
          title: '修改成功',
          content: shifted
            ? '已生成冲红 + 更正两条记录（跨期改期：原月份冲红抵消，新月份记入新日期）'
            : '已生成冲红 + 更正两条记录，历史链保留可审计',
          showCancel: false,
          success: () => this.goBack()
        })
      } else {
        wx.showToast({ title: '已记一笔', icon: 'success' })
        setTimeout(() => this.goBack(), 500)
      }
    }).catch((err) => {
      this.setData({ error: err.message || '保存失败', submitted: false })
    })
  }
})
