const api = require('../../utils/api')
const imp = require('../../utils/import')
const fmt = require('../../utils/format')

const PAGE_SIZE = 100

const SCOPES = [
  { value: 'all', label: '全部' },
  { value: 'included', label: '可入账' },
  { value: 'blocked', label: '有问题' },
  { value: 'duplicate', label: '已入账/重复' },
  { value: 'prevSkipped', label: '上次忽略' },
  { value: 'skipped', label: '跳过' },
  { value: 'refundedHint', label: '含退款提示' }
]

const ACTIONS = imp.ACTION_ORDER.map((v) => ({ id: v, label: imp.ACTION_LABEL[v] }))
const ISSUES = Object.keys(imp.ISSUE_LABEL).map((k) => ({ id: k, label: imp.ISSUE_LABEL[k] }))

function defaultFilters() {
  return { scope: 'all', payMethod: '__all__', ledgerId: '', owner: '', action: '', issue: '', dateFrom: '', dateTo: '', keyword: '' }
}

function parseAmount(text) {
  const s = String(text === undefined || text === null ? '' : text).trim()
  if (!s) return null
  const v = fmt.yuanToFen(s)
  return isNaN(v) || v <= 0 ? null : v
}

function optionLabels(list) {
  return (list || []).map((o) => o.label)
}

Page({
  data: {
    ready: false,
    errorText: '',
    entryLedgerId: '',
    ledgerName: '',
    sourceLabel: '',
    fileName: '',
    today: '',
    stats: { total: 0, included: 0, blocked: 0, duplicate: 0, prevSkipped: 0, skip: 0, text: {} },
    scopes: SCOPES,
    filters: defaultFilters(),
    activeChips: [],
    searchOpen: false,
    keywordDraft: '',
    rows: [],
    displayedCount: 0,
    filteredTotal: 0,
    hasMore: false,
    selectedCount: 0,
    allFilteredSelected: false,
    // 映射区
    payMethodsView: [],
    mappingLabels: [],
    showMapping: false,
    // 筛选抽屉
    showFilter: false,
    d: null,
    filterPayLabels: [],
    filterLedgerLabels: [],
    filterOwnerLabels: [],
    filterActionLabels: [],
    filterIssueLabels: [],
    // 批量抽屉
    showBatch: false,
    batch: null,
    // 单行编辑抽屉
    showEdit: false,
    edit: null,
    // 结果
    showResult: false,
    result: null,
    committing: false,
    committed: false
  },

  onLoad() {
    const draft = wx.getStorageSync('import_draft')
    if (!draft || !draft.payload) {
      this.items = []
      this.selected = new Set()
      this.setData({ ready: false, errorText: '预览数据已失效，请返回重新选择账单文件' })
      return
    }
    this.draft = draft
    this.payload = draft.payload
    this.targets = draft.payload.targets || []
    this.targetMap = {}
    this.targets.forEach((t) => { this.targetMap[t.id] = t })
    const entryId = draft.ledgerId || draft.payload.entryLedgerId
    this.entryTarget = this.targetMap[entryId] || this.targets[0] || null
    this.today = draft.payload.today || imp.todayStr()
    this.items = imp.normalizeItems(draft.payload.items, this.targets, this.today)
    this.selected = new Set()
    // 设为跳过时勾选「记住」的支付方式：{ [payMethodKey]: 'shared' | 'private' }（提交时随 remember 保存）
    this.rememberSkips = {}
    this.rowsLimit = PAGE_SIZE

    // 支付方式映射：[key] = { accountId, remember, scope }（scope: 'shared' 账本共享 / 'private' 仅自己）
    this.mapping = {}
    this.pmOrder = []
    ;(draft.payload.payMethods || []).forEach((pm) => {
      const key = pm.key || ''
      this.mapping[key] = { accountId: pm.accountId || '', remember: false, scope: 'shared' }
      this.pmOrder.push(key)
    })
    this.items.forEach((it) => {
      const key = it.payMethod || ''
      if (!this.mapping[key]) {
        this.mapping[key] = { accountId: '', remember: false, scope: 'shared' }
        this.pmOrder.push(key)
      }
    })
    this.mappingOpts = imp.accountOptions(this.entryTarget)
    this.mappingOpts[0] = { id: '', label: '不映射' }

    // 筛选选项
    this.filterOpts = {
      pay: imp.payMethodOptions(this.items),
      ledger: [{ id: '', label: '全部账本' }].concat(this.targets.map((t) => ({ id: t.id, label: t.name }))),
      owner: [{ id: '', label: '全部归属' }, { id: '__public__', label: '公共' }].concat(this.allMembers()),
      action: [{ id: '', label: '全部类型' }].concat(ACTIONS),
      issue: [{ id: '', label: '全部问题' }].concat(ISSUES)
    }

    this.setData({
      ready: true,
      errorText: '',
      entryLedgerId: entryId,
      ledgerName: (this.entryTarget && this.entryTarget.name) || '',
      sourceLabel: draft.source === 'alipay' ? '支付宝' : '微信支付',
      fileName: draft.fileName || draft.payload.fileName || '',
      today: this.today,
      filters: defaultFilters(),
      mappingLabels: optionLabels(this.mappingOpts),
      filterPayLabels: optionLabels(this.filterOpts.pay),
      filterLedgerLabels: optionLabels(this.filterOpts.ledger),
      filterOwnerLabels: optionLabels(this.filterOpts.owner),
      filterActionLabels: optionLabels(this.filterOpts.action),
      filterIssueLabels: optionLabels(this.filterOpts.issue)
    }, () => this.refresh())
  },

  onUnload() {
    // 已提交或返回时草稿仅在预览页往返期间保留；返回导入页时会清空
  },

  allMembers() {
    const seen = {}
    const out = []
    this.targets.forEach((t) => {
      ;(t.members || []).forEach((m) => {
        if (seen[m.userId]) return
        seen[m.userId] = true
        out.push({ id: m.userId, label: m.name })
      })
    })
    return out
  },

  // ------------------------------------------------------------------ 派生数据刷新

  refresh() {
    const filters = this.data.filters
    const stats = imp.summarize(this.items)
    const statText = {
      includedSummary: '支出 ' + stats.expenseCount + ' 笔 ¥' + fmt.money(stats.expenseTotal) +
        ' · 收入 ' + stats.incomeCount + ' 笔 ¥' + fmt.money(stats.incomeTotal),
      restSummary: '转账 ' + stats.transferCount + ' 笔 ¥' + fmt.money(stats.transferTotal) +
        ' · 退款 ' + stats.refundCount + ' 笔 ¥' + fmt.money(stats.refundTotal)
    }
    const filtered = imp.filterItems(this.items, filters)
    this.filtered = filtered
    if (filtered.length < this.rowsLimit) this.rowsLimit = Math.max(PAGE_SIZE, filtered.length)
    const rows = filtered.slice(0, this.rowsLimit).map((it) => {
      const r = imp.viewRow(it, this.targetMap[it.ledgerId] || null, this.data.entryLedgerId)
      r.selected = this.selected.has(it.externalKey)
      return r
    })
    const selectedCount = this.selected.size
    const allSelected = filtered.length > 0 && filtered.every((it) => this.selected.has(it.externalKey))

    // 映射区视图
    const counts = {}
    this.items.forEach((it) => {
      const key = it.payMethod || ''
      counts[key] = (counts[key] || 0) + 1
    })
    const payMethodsView = this.pmOrder.map((key) => {
      const m = this.mapping[key] || { accountId: '', remember: false, scope: 'shared' }
      const idx = imp.indexOfId(this.mappingOpts, m.accountId)
      return {
        key,
        label: key || '（未注明支付方式）',
        count: counts[key] || 0,
        accountIndex: idx,
        accountLabel: (this.mappingOpts[idx] && this.mappingOpts[idx].label) || '不映射',
        remember: !!m.remember,
        privateOnly: m.scope === 'private'
      }
    })

    this.setData({
      stats: Object.assign({}, stats, { text: statText }),
      activeChips: imp.activeChips(filters, this.targets),
      rows,
      displayedCount: rows.length,
      filteredTotal: filtered.length,
      hasMore: filtered.length > rows.length,
      selectedCount,
      allFilteredSelected: allSelected,
      payMethodsView
    })
  },

  // ------------------------------------------------------------------ 筛选

  onScopeTap(e) {
    const scope = e.currentTarget.dataset.scope
    if (scope === this.data.filters.scope) return
    this.rowsLimit = PAGE_SIZE
    this.setData({ 'filters.scope': scope }, () => this.refresh())
  },

  onToggleSearch() {
    this.setData({ searchOpen: !this.data.searchOpen, keywordDraft: this.data.filters.keyword || '' })
  },

  onSearchInput(e) {
    this.setData({ keywordDraft: e.detail.value })
  },

  onApplySearch() {
    const kw = String(this.data.keywordDraft || '').trim()
    this.rowsLimit = PAGE_SIZE
    this.setData({ 'filters.keyword': kw }, () => this.refresh())
  },

  onCancelSearch() {
    this.rowsLimit = PAGE_SIZE
    this.setData({ searchOpen: false, keywordDraft: '', 'filters.keyword': '' }, () => this.refresh())
  },

  openFilter() {
    const f = this.data.filters
    const payIdx = Math.max(0, this.filterOpts.pay.findIndex((o) => o.value === f.payMethod))
    const ownerId = f.owner || ''
    this.setData({
      showFilter: true,
      d: {
        payIndex: payIdx,
        ledgerIndex: imp.indexOfId(this.filterOpts.ledger, f.ledgerId),
        ownerIndex: imp.indexOfId(this.filterOpts.owner, ownerId),
        actionIndex: imp.indexOfId(this.filterOpts.action, f.action),
        issueIndex: imp.indexOfId(this.filterOpts.issue, f.issue),
        dateFrom: f.dateFrom || '',
        dateTo: f.dateTo || '',
        keyword: f.keyword || ''
      }
    })
  },

  closeFilter() {
    this.setData({ showFilter: false })
  },

  onD(patch) {
    this.setData({ d: Object.assign({}, this.data.d, patch) })
  },

  onDPay(e) { this.onD({ payIndex: Number(e.detail.value) }) },
  onDLedger(e) { this.onD({ ledgerIndex: Number(e.detail.value) }) },
  onDOwner(e) { this.onD({ ownerIndex: Number(e.detail.value) }) },
  onDAction(e) { this.onD({ actionIndex: Number(e.detail.value) }) },
  onDIssue(e) { this.onD({ issueIndex: Number(e.detail.value) }) },
  onDDateFrom(e) { this.onD({ dateFrom: e.detail.value }) },
  onDDateTo(e) { this.onD({ dateTo: e.detail.value }) },
  onDKeyword(e) { this.onD({ keyword: e.detail.value }) },

  resetDraft() {
    this.setData({
      d: { payIndex: 0, ledgerIndex: 0, ownerIndex: 0, actionIndex: 0, issueIndex: 0, dateFrom: '', dateTo: '', keyword: '' }
    })
  },

  applyFilter() {
    const d = this.data.d || {}
    const opts = this.filterOpts
    const pick = (list, idx) => (list[idx] || {})
    const pay = pick(opts.pay, d.payIndex)
    const ledger = pick(opts.ledger, d.ledgerIndex)
    const owner = pick(opts.owner, d.ownerIndex)
    const action = pick(opts.action, d.actionIndex)
    const issue = pick(opts.issue, d.issueIndex)
    const filters = {
      scope: this.data.filters.scope,
      payMethod: pay.value === undefined ? '__all__' : pay.value,
      ledgerId: ledger.id || '',
      owner: owner.id || '',
      action: action.id || '',
      issue: issue.id || '',
      dateFrom: String(d.dateFrom || ''),
      dateTo: String(d.dateTo || ''),
      keyword: String(d.keyword || '').trim()
    }
    this.rowsLimit = PAGE_SIZE
    this.setData({ showFilter: false, filters }, () => this.refresh())
  },

  onRemoveChip(e) {
    const key = e.currentTarget.dataset.key
    const def = defaultFilters()
    const patch = { ['filters.' + key]: def[key] }
    if (key === 'keyword') patch.keywordDraft = ''
    this.rowsLimit = PAGE_SIZE
    this.setData(patch, () => this.refresh())
  },

  onClearFilters() {
    const def = defaultFilters()
    def.scope = this.data.filters.scope
    this.rowsLimit = PAGE_SIZE
    this.setData({ filters: def, keywordDraft: '' }, () => this.refresh())
  },

  onLoadMoreRows() {
    this.rowsLimit += PAGE_SIZE
    this.refresh()
  },

  // ------------------------------------------------------------------ 选择与批量

  onToggleSelect(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    if (this.selected.has(key)) this.selected.delete(key)
    else this.selected.add(key)
    this.refresh()
  },

  onSelectAllFiltered() {
    const list = this.filtered || []
    if (!list.length) return
    if (this.data.allFilteredSelected) {
      list.forEach((it) => this.selected.delete(it.externalKey))
    } else {
      list.forEach((it) => this.selected.add(it.externalKey))
    }
    this.refresh()
  },

  onClearSelection() {
    this.selected.clear()
    this.refresh()
  },

  onOpenBatch() {
    if (!this.data.selectedCount) return
    const firstKey = Array.from(this.selected)[0]
    const first = this.items.find((it) => it.externalKey === firstKey)
    if (!first) return
    const target = this.targetMap[first.ledgerId] || this.entryTarget
    const ownerOpts = imp.ownerOptions(target)
    const ledgerOpts = this.targets.map((t) => ({ id: t.id, label: t.name }))
    const allCats = ((target && target.categories && target.categories.expense) || [])
      .concat((target && target.categories && target.categories.income) || [])
    const catOpts = [{ id: '', label: '未选' }].concat(allCats.map((c) => ({ id: c.id, label: c.path || c.name })))
    const accOpts = imp.accountOptions(target)
    this.batchOpts = { ownerOpts, ledgerOpts, catOpts, accOpts, refLedgerId: target.id }
    this.setData({
      showBatch: true,
      batch: {
        refLedgerName: target.name,
        ownerLabels: optionLabels(ownerOpts),
        ownerIndex: 0,
        ledgerLabels: optionLabels(ledgerOpts),
        ledgerIndex: imp.indexOfId(ledgerOpts, first.ledgerId),
        categoryLabels: optionLabels(catOpts),
        categoryIndex: 0,
        accountLabels: optionLabels(accOpts),
        accountIndex: 0,
        skipRemember: false,
        skipPrivate: false
      }
    })
  },

  closeBatch() {
    this.setData({ showBatch: false })
  },

  onBatchPick(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ ['batch.' + field]: Number(e.detail.value) })
  },

  applyBatch(newItems, message) {
    this.items = newItems
    const firstKey = Array.from(this.selected)[0]
    if (firstKey) {
      const exists = this.items.some((it) => it.externalKey === firstKey)
      if (!exists) this.selected.clear()
    }
    this.setData({ showBatch: false })
    this.refresh()
    if (message) wx.showToast({ title: message, icon: 'none' })
  },

  onBatchInclude() {
    this.applyBatch(imp.setInclude(this.items, this.selected, true, this.targets, this.today), '已设为入账')
  },

  onBatchSkip() {
    const nextItems = imp.setInclude(this.items, this.selected, false, this.targets, this.today)
    let message = '已设为跳过'
    const batch = this.data.batch || {}
    if (batch.skipRemember) {
      const pms = imp.selectedPayMethods(nextItems, this.selected)
      if (pms.length) {
        const scope = batch.skipPrivate ? 'private' : 'shared'
        pms.forEach((k) => { this.rememberSkips[k] = scope })
        message = '已设为跳过，记住 ' + pms.length + ' 个支付方式'
      } else {
        message = '已设为跳过（选中行没有支付方式，未记住规则）'
      }
    }
    this.applyBatch(nextItems, message)
  },

  onBatchSkipRemember(e) {
    this.setData({ 'batch.skipRemember': !!e.detail.value })
  },

  onBatchSkipPrivate(e) {
    this.setData({ 'batch.skipPrivate': !!e.detail.value })
  },

  onBatchOwner() {
    const opt = this.batchOpts.ownerOpts[this.data.batch.ownerIndex]
    if (!opt) return
    const ownerId = opt.id === '__public__' ? null : opt.id
    this.applyBatch(imp.batchSetOwner(this.items, this.selected, ownerId, ownerId ? opt.label : null,
      this.targets, this.today), '已改归属人')
  },

  onBatchLedger() {
    const opt = this.batchOpts.ledgerOpts[this.data.batch.ledgerIndex]
    if (!opt) return
    this.applyBatch(imp.changeLedger(this.items, this.selected, opt.id, this.targets, this.today), '已改目标账本')
  },

  onBatchCategory() {
    const opt = this.batchOpts.catOpts[this.data.batch.categoryIndex]
    if (!opt || !opt.id) {
      wx.showToast({ title: '请先选择类别', icon: 'none' })
      return
    }
    this.applyBatch(imp.batchSetCategory(this.items, this.selected,
      { ledgerId: this.batchOpts.refLedgerId, categoryId: opt.id }, this.targets, this.today), '已改类别')
  },

  onBatchFrom() {
    this.applyAccountField('fromAccountId', 'accountIndex')
  },

  onBatchTo() {
    this.applyAccountField('toAccountId', 'accountIndex')
  },

  applyAccountField(field, indexKey) {
    const opt = this.batchOpts.accOpts[this.data.batch[indexKey]]
    if (!opt || !opt.id) {
      wx.showToast({ title: '请先选择账户', icon: 'none' })
      return
    }
    this.applyBatch(imp.batchSetAccount(this.items, this.selected, field,
      { ledgerId: this.batchOpts.refLedgerId, accountId: opt.id }, this.targets, this.today), '已改账户')
  },

  // ------------------------------------------------------------------ 支付方式映射

  openMapping() {
    this.setData({ showMapping: true })
  },

  closeMapping() {
    this.setData({ showMapping: false })
  },

  onMapAccount(e) {
    const key = e.currentTarget.dataset.key || ''
    const idx = Number(e.detail.value)
    const opt = this.mappingOpts[idx]
    if (!opt) return
    const m = this.mapping[key] || { accountId: '', remember: false, scope: 'shared' }
    const prev = m.accountId || ''
    m.accountId = opt.id || ''
    this.mapping[key] = m
    this.items = imp.mapPayMethod(this.items, key, m.accountId, prev, this.targets, this.today)
    this.refresh()
  },

  onMapRemember(e) {
    const key = e.currentTarget.dataset.key || ''
    const checked = !!e.detail.value
    if (!this.mapping[key]) this.mapping[key] = { accountId: '', remember: false, scope: 'shared' }
    this.mapping[key].remember = checked
    this.refresh()
  },

  // 记住的规则是「仅自己」还是「账本共享」
  onMapPrivate(e) {
    const key = e.currentTarget.dataset.key || ''
    const checked = !!e.detail.value
    if (!this.mapping[key]) this.mapping[key] = { accountId: '', remember: false, scope: 'shared' }
    this.mapping[key].scope = checked ? 'private' : 'shared'
    this.refresh()
  },

  // ------------------------------------------------------------------ 单行编辑

  buildEditState(item) {
    const target = this.targetMap[item.ledgerId] || null
    const ledgers = this.targets.map((t) => ({ id: t.id, label: t.name }))
    const actions = ACTIONS
    const dir = item.action === 'expense' ? 'expense' : (item.action === 'income' ? 'income' : null)
    const cats = dir ? imp.categoryOptions(target, dir) : [{ id: '', label: '不适用（转账 / 退款）' }]
    const accs = imp.accountOptions(target)
    const owners = imp.ownerOptions(target)
    const refunds = [{ key: '', label: '未选原支出' }].concat(
      this.items
        .filter((x) => x.ledgerId === item.ledgerId && x.externalKey !== item.externalKey &&
          (x.action === 'expense' || x.origAction === 'expense'))
        .map((x) => ({
          key: x.externalKey,
          label: (x.date || '?') + ' ' + (x.counterparty || x.goods || '支出') + ' ¥' + fmt.money(x.amount || 0)
        }))
    )
    if (item.refundOfKey && !refunds.some((r) => r.key === item.refundOfKey)) {
      refunds.push({ key: item.refundOfKey, label: '已匹配原支出（' + item.refundOfKey + '）' })
    }
    const editOpts = { actions, ledgers, cats, accs, owners, refunds, dir }
    this.editOpts = editOpts
    this.editItem = imp.cloneItem(item)
    const edit = {
      key: item.externalKey,
      title: item.counterparty || item.goods || item.platformType || '账单行',
      sub: '第 ' + item.rowNo + ' 行 · 单号 ' + (item.externalNo || item.externalKey),
      payMethod: item.payMethod || '未注明',
      goods: item.goods || '',
      status: item.status || '',
      action: item.action,
      actionIndex: Math.max(0, actions.findIndex((a) => a.id === item.action)),
      actionLabels: optionLabels(actions),
      ledgerId: item.ledgerId,
      ledgerIndex: imp.indexOfId(ledgers, item.ledgerId),
      ledgerLabels: optionLabels(ledgers),
      date: item.date || this.today,
      amountText: item.amount ? fmt.fenToYuan(item.amount) : '',
      categoryId: item.categoryId || '',
      categoryIndex: imp.indexOfId(cats, item.categoryId || ''),
      categoryLabels: optionLabels(cats),
      categoryDisabled: !dir,
      fromAccountId: item.fromAccountId || '',
      fromIndex: imp.indexOfId(accs, item.fromAccountId || ''),
      fromLabels: optionLabels(accs),
      toAccountId: item.toAccountId || '',
      toIndex: imp.indexOfId(accs, item.toAccountId || ''),
      toLabels: optionLabels(accs),
      ownerId: item.ownerUserId || '__public__',
      ownerIndex: imp.ownerIndex(owners, item.ownerUserId),
      ownerLabels: optionLabels(owners),
      remark: item.remark || '',
      refundOfKey: item.refundOfKey || '',
      refundIndex: Math.max(0, refunds.findIndex((r) => r.key === (item.refundOfKey || ''))),
      refundLabels: optionLabels(refunds),
      showRefund: item.action === 'refund',
      hints: { issues: [], flags: [], included: false, text: '' }
    }
    return this.withHints(edit)
  },

  candidateFromEdit(edit) {
    const opts = this.editOpts
    const it = Object.assign({}, this.editItem, {
      action: edit.action,
      ledgerId: edit.ledgerId,
      date: edit.date,
      amount: parseAmount(edit.amountText),
      categoryId: opts.dir ? (edit.categoryId || null) : null,
      fromAccountId: edit.fromAccountId || null,
      toAccountId: edit.toAccountId || null,
      ownerUserId: edit.ownerId === '__public__' ? null : edit.ownerId,
      remark: String(edit.remark || '').trim() || null,
      refundOfKey: edit.action === 'refund' ? (edit.refundOfKey || null) : null
    })
    if (it.action !== 'skip' && edit.action !== 'skip') {
      it.flags = (it.flags || []).filter((f) => f !== 'prevSkipped')
    }
    return imp.computeItem(it, this.targetMap, this.today)
  },

  withHints(edit) {
    const cand = this.candidateFromEdit(edit)
    const issues = (cand.issues || []).map((x) => imp.ISSUE_LABEL[x] || x)
    const flags = (cand.flags || []).map((x) => imp.FLAG_LABEL[x] || x)
    let text = ''
    if (cand.included) text = '保存后将入账'
    else if ((cand.flags || []).indexOf('duplicate') >= 0) text = '该行已入账（重复），保存后仍不会入账'
    else if (cand.issues && cand.issues.length) text = '还有问题未解决，保存后不会入账'
    else if (cand.action === 'skip') text = '保存后按跳过处理（不入账）'
    const next = Object.assign({}, edit, { hints: { issues, flags, included: !!cand.included, text } })
    return next
  },

  onOpenEdit(e) {
    const key = e.currentTarget.dataset.key
    const item = this.items.find((it) => it.externalKey === key)
    if (!item) return
    if (this.data.committed) {
      wx.showToast({ title: '本次导入已提交', icon: 'none' })
      return
    }
    const edit = this.buildEditState(item)
    this.setData({ showEdit: true, edit })
  },

  closeEdit() {
    this.setData({ showEdit: false })
  },

  setEdit(patch) {
    const merged = Object.assign({}, this.data.edit, patch)
    this.setData({ edit: this.withHints(merged) })
  },

  onEditAction(e) {
    const idx = Number(e.detail.value)
    const action = this.editOpts.actions[idx].id
    const target = this.targetMap[this.data.edit.ledgerId] || null
    const dir = action === 'expense' ? 'expense' : (action === 'income' ? 'income' : null)
    const cats = dir ? imp.categoryOptions(target, dir) : [{ id: '', label: '不适用（转账 / 退款）' }]
    this.editOpts.cats = cats
    this.editOpts.dir = dir
    const curCat = cats.some((c) => c.id === this.data.edit.categoryId) ? this.data.edit.categoryId : ''
    this.setEdit({
      action,
      actionIndex: idx,
      categoryId: curCat,
      categoryIndex: imp.indexOfId(cats, curCat),
      categoryLabels: optionLabels(cats),
      categoryDisabled: !dir,
      showRefund: action === 'refund'
    })
  },

  onEditDate(e) { this.setEdit({ date: e.detail.value }) },
  onEditAmount(e) { this.setEdit({ amountText: e.detail.value }) },
  onEditRemark(e) { this.setEdit({ remark: e.detail.value }) },

  onEditCategory(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.cats[idx]
    this.setEdit({ categoryIndex: idx, categoryId: opt ? opt.id : '' })
  },

  onEditFrom(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.accs[idx]
    this.setEdit({ fromIndex: idx, fromAccountId: opt ? opt.id : '' })
  },

  onEditTo(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.accs[idx]
    this.setEdit({ toIndex: idx, toAccountId: opt ? opt.id : '' })
  },

  onEditOwner(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.owners[idx]
    this.setEdit({ ownerIndex: idx, ownerId: opt ? opt.id : '__public__' })
  },

  onEditRefund(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.refunds[idx]
    this.setEdit({ refundIndex: idx, refundOfKey: opt ? opt.key : '' })
  },

  onEditLedger(e) {
    const idx = Number(e.detail.value)
    const opt = this.editOpts.ledgers[idx]
    if (!opt || opt.id === this.data.edit.ledgerId) return
    const key = this.data.edit.key
    const cand = this.candidateFromEdit(this.data.edit)
    const mapped = imp.changeLedger([cand], [key], opt.id, this.targets, this.today)[0]
    const edit = this.buildEditState(mapped)
    this.setData({ edit })
  },

  onEditSave() {
    const cand = this.candidateFromEdit(this.data.edit)
    const key = this.data.edit.key
    this.items = this.items.map((it) => (it.externalKey === key ? cand : it))
    this.setData({ showEdit: false })
    this.refresh()
    wx.showToast({ title: cand.included ? '已保存，将入账' : '已保存', icon: 'none' })
  },

  // ------------------------------------------------------------------ 提交

  onCommit() {
    if (this.data.committing || this.data.committed) return
    const st = imp.summarize(this.items)
    if (st.included === 0) {
      wx.showToast({ title: '没有可入账的行', icon: 'none' })
      return
    }
    const skipped = st.total - st.included
    wx.showModal({
      title: '确认入账',
      content: '共 ' + st.total + ' 行：入账 ' + st.included + ' 行，跳过 ' + skipped + ' 行（含重复、有问题或标为跳过的行）。入账后可在流水中修改或删除。',
      confirmText: '入账',
      success: (r) => {
        if (r.confirm) this.doCommit()
      }
    })
  },

  doCommit() {
    this.setData({ committing: true })
    const skipRules = Object.keys(this.rememberSkips || {}).map((key) => ({ key, scope: this.rememberSkips[key] }))
    const remember = imp.buildRemember(this.mapping, this.data.entryLedgerId, skipRules)
    const body = imp.buildCommitPayload(this.draft.source, this.draft.fileName, this.items, remember)
    api.commitImport(this.draft.ledgerId, body).then((res) => {
      const results = (res.results || []).map((r) => ({
        ledgerId: r.ledgerId,
        ledgerName: (this.targetMap[r.ledgerId] && this.targetMap[r.ledgerId].name) || r.ledgerId,
        imported: r.imported,
        skipped: r.skipped,
        duplicate: r.duplicate
      }))
      this.selected.clear()
      this.rememberSkips = {}
      wx.removeStorageSync('import_draft')
      this.setData({
        committing: false,
        committed: true,
        showResult: true,
        result: {
          batchId: res.batchId,
          total: res.total,
          imported: res.imported,
          skipped: res.skipped,
          duplicate: res.duplicate,
          results
        }
      })
      this.refresh()
    }).catch((err) => {
      this.setData({ committing: false })
      wx.showModal({
        title: '入账失败',
        content: (err && err.message) || '请稍后重试',
        showCancel: false
      })
    })
  },

  onResultRecords() {
    wx.switchTab({ url: '/pages/records/records' })
  },

  onResultAgain() {
    wx.navigateBack()
  },

  closeResult() {
    if (this.data.committed) {
      wx.navigateBack()
      return
    }
    this.setData({ showResult: false })
  },

  onBack() {
    wx.navigateBack()
  }
})
