const api = require('../../utils/api')
const fmt = require('../../utils/format')

const TYPES = [
  { value: '', label: '全部' },
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'refund', label: '退款' },
  { value: 'transfer', label: '调拨' },
  { value: 'opening', label: '期初' },
  { value: 'adjustment', label: '调整' }
]

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    month: fmt.currentMonth(),
    monthText: fmt.monthLabel(fmt.currentMonth()),
    periodLabel: '本月',
    loading: false,
    loadingMore: false,
    hasMore: false,
    page: 1,
    error: '',
    types: TYPES,
    // 选项
    accountLabels: ['全部账户'],
    accountIds: [''],
    ownerLabels: ['全部成员', '公共支出'],
    ownerIds: ['', 'public'],
    categoryLabels: ['全部类别'],
    categoryIds: [''],
    // 已应用筛选
    filterType: '',
    filterAccountIndex: 0,
    filterOwnerIndex: 0,
    filterCategoryIndex: 0,
    filterKeyword: '',
    includeReversed: false,
    filterCount: 0,
    activeChips: [],
    // 草稿（筛选抽屉）
    showFilter: false,
    dType: '',
    dAccountIndex: 0,
    dOwnerIndex: 0,
    dCategoryIndex: 0,
    dKeyword: '',
    dIncludeReversed: false,
    // 搜索
    searchOpen: false,
    searchDraft: '',
    // 汇总 & 分组
    summary: { incomeYuan: '¥0.00', expenseYuan: '¥0.00', netYuan: '¥0.00', note: '' },
    dayGroups: []
  },

  onLoad(query) {
    this.pendingQuery = {
      accountId: (query && query.accountId) || '',
      categoryId: (query && query.categoryId) || '',
      ownerUserId: (query && query.ownerUserId) || '',
      keyword: (query && query.keyword) || ''
    }
    this.rawItems = []
    this.colorMap = {}
    this.queryApplied = false
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setSelected(1)
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    if (!app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/index/index' })
      return
    }
    const ledgerId = app.globalData.ledgerId
    const changed = ledgerId !== this.data.ledgerId
    if (changed) {
      this.rawItems = []
      this.queryApplied = false
      this.setData({ ledgerId, dayGroups: [] })
      this.loadOptions().then(() => {
        this.loadLedgerPrefs()
        this.applyPendingQuery()
        this.applyFiltersFromData()
        this.reload()
      })
    } else {
      this.reload()
    }
  },

  onPullDownRefresh() {
    this.reload().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loadingMore && !this.data.loading) this.loadMore()
  },

  loadLedgerPrefs() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({ canWrite: (l.permissions || []).indexOf('record.write') >= 0 })
    }).catch(() => {})
  },

  loadOptions() {
    const id = this.data.ledgerId
    return Promise.all([
      api.accounts(id).catch(() => []),
      api.members(id, 'active').catch(() => []),
      api.categories(id, true).catch(() => ({ income: [], expense: [] }))
    ]).then(([accounts, members, cats]) => {
      const accs = accounts || []
      const mems = members || []
      const catObj = cats || { income: [], expense: [] }
      this.colorMap = fmt.buildCategoryMap(catObj)
      const leaves = fmt.flattenLeaves(catObj.income || [], '', []).concat(fmt.flattenLeaves(catObj.expense || [], '', []))
        .filter((c) => c.status !== 'disabled')
      this.setData({
        accountLabels: ['全部账户'].concat(accs.map((a) => a.name + (a.tailNo ? '（' + a.tailNo + '）' : ''))),
        accountIds: [''].concat(accs.map((a) => a.id)),
        ownerLabels: ['全部成员', '公共支出'].concat(mems.map((m) => m.nickname || m.username)),
        ownerIds: ['', 'public'].concat(mems.map((m) => m.userId)),
        categoryLabels: ['全部类别'].concat(leaves.map((c) => (c.direction === 'income' ? '[收] ' : '[支] ') + c.label)),
        categoryIds: [''].concat(leaves.map((c) => c.id))
      })
    })
  },

  applyPendingQuery() {
    if (this.queryApplied) return
    this.queryApplied = true
    const q = this.pendingQuery || {}
    if (!q.accountId && !q.categoryId && !q.ownerUserId && !q.keyword) return
    const patch = {}
    if (q.accountId) {
      const i = this.data.accountIds.indexOf(q.accountId)
      if (i >= 0) patch.filterAccountIndex = i
    }
    if (q.categoryId) {
      const i = this.data.categoryIds.indexOf(q.categoryId)
      if (i >= 0) patch.filterCategoryIndex = i
    }
    if (q.ownerUserId) {
      const i = this.data.ownerIds.indexOf(q.ownerUserId)
      if (i >= 0) patch.filterOwnerIndex = i
    }
    if (q.keyword) patch.filterKeyword = q.keyword
    this.setData(patch)
  },

  currentFilters() {
    const d = this.data
    return {
      businessType: d.filterType,
      accountId: d.accountIds[d.filterAccountIndex] || '',
      ownerUserId: d.ownerIds[d.filterOwnerIndex] || '',
      categoryId: d.categoryIds[d.filterCategoryIndex] || '',
      keyword: d.filterKeyword || '',
      includeReversed: !!d.includeReversed
    }
  },

  applyFiltersFromData() {
    const f = this.currentFilters()
    const chips = []
    if (f.businessType) {
      const t = TYPES.find((x) => x.value === f.businessType)
      chips.push({ key: 'type', label: '类型 ' + (t ? t.label : f.businessType) })
    }
    if (f.accountId) chips.push({ key: 'account', label: '账户 ' + this.data.accountLabels[this.data.filterAccountIndex] })
    if (f.ownerUserId) chips.push({ key: 'owner', label: '成员 ' + this.data.ownerLabels[this.data.filterOwnerIndex] })
    if (f.categoryId) chips.push({ key: 'category', label: '类别 ' + this.data.categoryLabels[this.data.filterCategoryIndex] })
    if (f.keyword) chips.push({ key: 'keyword', label: '备注 "' + f.keyword + '"' })
    if (f.includeReversed) chips.push({ key: 'reversed', label: '含已冲红记录' })
    this.setData({ activeChips: chips, filterCount: chips.length })
  },

  reload() {
    this.rawItems = []
    this.setData({ page: 1, dayGroups: [], hasMore: false, error: '' })
    this.loadSummary()
    return this.load()
  },

  loadSummary() {
    const d = this.data
    const range = fmt.monthRange(d.month)
    const f = this.currentFilters()
    const params = { dateFrom: range.dateFrom, dateTo: range.dateTo }
    if (f.accountId) params.accountId = f.accountId
    if (f.ownerUserId) params.ownerUserId = f.ownerUserId
    if (f.categoryId) params.categoryId = f.categoryId
    api.statsSummary(d.ledgerId, params).then((s) => {
      const noteParts = ['按业务日期归期']
      if (s.backfillCount > 0) noteParts.push('含 ' + s.backfillCount + ' 笔补记')
      if (s.refundTotal > 0) noteParts.push('退款抵减 ' + fmt.yuan(s.refundTotal))
      if (s.investmentLoss > 0) noteParts.push('投资亏损 ' + fmt.yuan(s.investmentLoss))
      this.setData({
        summary: {
          incomeYuan: fmt.yuan(s.income),
          expenseYuan: fmt.yuan(s.expense),
          netYuan: fmt.yuan(s.net),
          note: noteParts.join(' · ')
        }
      })
    }).catch(() => {})
  },

  buildParams() {
    const d = this.data
    const range = fmt.monthRange(d.month)
    const f = this.currentFilters()
    const p = {
      page: d.page,
      size: 20,
      scope: f.includeReversed ? 'all' : 'effective',
      dateFrom: range.dateFrom,
      dateTo: range.dateTo
    }
    if (f.businessType) p.businessType = f.businessType
    if (f.accountId) p.accountId = f.accountId
    if (f.ownerUserId) p.ownerUserId = f.ownerUserId
    if (f.categoryId) p.categoryId = f.categoryId
    if (f.keyword) p.keyword = f.keyword
    return p
  },

  load() {
    if (this.data.loading) return Promise.resolve()
    this.setData({ loading: true, error: '' })
    const page = this.data.page
    return api.records(this.data.ledgerId, this.buildParams()).then((res) => {
      const items = (res.items || []).map((r, i) => {
        const it = fmt.recordItem(r, this.colorMap)
        it.key = r.id + '|' + (r.seq || i)
        return it
      })
      this.rawItems = page === 1 ? items : this.rawItems.concat(items)
      this.setData({
        dayGroups: this.buildGroups(this.rawItems),
        hasMore: !!res.hasMore,
        page: page + 1
      })
    }).catch((err) => {
      this.setData({ error: err.message || '加载失败' })
    }).finally(() => this.setData({ loading: false }))
  },

  loadMore() {
    if (!this.data.hasMore || this.data.loadingMore || this.data.loading) return
    this.setData({ loadingMore: true })
    api.records(this.data.ledgerId, this.buildParams()).then((res) => {
      const items = (res.items || []).map((r, i) => {
        const it = fmt.recordItem(r, this.colorMap)
        it.key = r.id + '|' + (r.seq || i)
        return it
      })
      this.rawItems = this.rawItems.concat(items)
      this.setData({
        dayGroups: this.buildGroups(this.rawItems),
        hasMore: !!res.hasMore,
        page: this.data.page + 1
      })
    }).catch(fmt.toastError).finally(() => this.setData({ loadingMore: false }))
  },

  buildGroups(items) {
    const groups = []
    const map = {}
    items.forEach((r) => {
      const key = r.businessDate || ''
      if (!map[key]) {
        map[key] = { date: key, label: fmt.dayLabel(key), outFen: 0, inFen: 0, sumText: '', items: [] }
        groups.push(map[key])
      }
      const g = map[key]
      g.items.push(r)
      if (r.recordRole === 'reversal') return
      if (r.kind === 'expense') g.outFen += Number(r.amount || 0)
      else if (r.kind === 'refund') g.outFen -= Number(r.amount || 0)
      else if (r.kind === 'income') g.inFen += Number(r.amount || 0)
    })
    groups.forEach((g) => {
      const parts = []
      if (g.outFen > 0) parts.push('支 ' + fmt.yuan(g.outFen))
      if (g.inFen > 0) parts.push('收 ' + fmt.yuan(g.inFen))
      g.sumText = parts.join(' · ')
    })
    return groups
  },

  // ---------- 期间 ----------
  prevMonth() {
    this.changeMonth(fmt.monthAdd(this.data.month, -1))
  },
  nextMonth() {
    const next = fmt.monthAdd(this.data.month, 1)
    if (next > fmt.currentMonth()) {
      wx.showToast({ title: '不能查看未来月份', icon: 'none' })
      return
    }
    this.changeMonth(next)
  },
  onMonthPick(e) {
    if (e.detail && e.detail.value) this.changeMonth(e.detail.value)
  },
  changeMonth(month) {
    const m = month > fmt.currentMonth() ? fmt.currentMonth() : month
    this.setData({
      month: m,
      monthText: fmt.monthLabel(m),
      periodLabel: m === fmt.currentMonth() ? '本月' : fmt.monthLabel(m)
    })
    this.reload()
  },

  // ---------- 搜索 ----------
  toggleSearch() {
    this.setData({ searchOpen: !this.data.searchOpen, searchDraft: this.data.filterKeyword || '' })
  },
  onSearchInput(e) {
    this.setData({ searchDraft: e.detail.value })
  },
  applySearch() {
    const kw = (this.data.searchDraft || '').trim()
    this.setData({ filterKeyword: kw })
    this.applyFiltersFromData()
    this.reload()
  },
  cancelSearch() {
    this.setData({ searchOpen: false, searchDraft: this.data.filterKeyword || '' })
  },

  // ---------- 筛选抽屉 ----------
  openFilter() {
    const d = this.data
    this.setData({
      showFilter: true,
      dType: d.filterType,
      dAccountIndex: d.filterAccountIndex,
      dOwnerIndex: d.filterOwnerIndex,
      dCategoryIndex: d.filterCategoryIndex,
      dKeyword: d.filterKeyword,
      dIncludeReversed: d.includeReversed
    })
  },
  closeFilter() {
    this.setData({ showFilter: false })
  },
  setDraftType(e) {
    this.setData({ dType: e.currentTarget.dataset.value || '' })
  },
  onDraftAccount(e) {
    this.setData({ dAccountIndex: Number(e.detail.value) })
  },
  onDraftOwner(e) {
    this.setData({ dOwnerIndex: Number(e.detail.value) })
  },
  onDraftCategory(e) {
    this.setData({ dCategoryIndex: Number(e.detail.value) })
  },
  onDraftKeyword(e) {
    this.setData({ dKeyword: e.detail.value })
  },
  onDraftReversed(e) {
    this.setData({ dIncludeReversed: !!e.detail.value })
  },
  resetDraft() {
    this.setData({
      dType: '', dAccountIndex: 0, dOwnerIndex: 0, dCategoryIndex: 0, dKeyword: '', dIncludeReversed: false
    })
  },
  applyFilter() {
    this.setData({
      filterType: this.data.dType,
      filterAccountIndex: this.data.dAccountIndex,
      filterOwnerIndex: this.data.dOwnerIndex,
      filterCategoryIndex: this.data.dCategoryIndex,
      filterKeyword: (this.data.dKeyword || '').trim(),
      includeReversed: this.data.dIncludeReversed,
      showFilter: false
    })
    this.applyFiltersFromData()
    this.reload()
  },
  removeChip(e) {
    const key = e.currentTarget.dataset.key
    const patch = {}
    if (key === 'type') patch.filterType = ''
    else if (key === 'account') patch.filterAccountIndex = 0
    else if (key === 'owner') patch.filterOwnerIndex = 0
    else if (key === 'category') patch.filterCategoryIndex = 0
    else if (key === 'keyword') patch.filterKeyword = ''
    else if (key === 'reversed') patch.includeReversed = false
    this.setData(patch, () => {
      this.applyFiltersFromData()
      this.reload()
    })
  },
  resetAll() {
    this.setData({
      filterType: '',
      filterAccountIndex: 0,
      filterOwnerIndex: 0,
      filterCategoryIndex: 0,
      filterKeyword: '',
      includeReversed: false
    }, () => {
      this.applyFiltersFromData()
      this.reload()
    })
  },

  onEmptyAction() {
    if (this.data.filterCount > 0) {
      this.resetAll()
      return
    }
    if (this.data.canWrite) wx.navigateTo({ url: '/pages/record-edit/record-edit?type=expense' })
  },

  loadMoreTap() {
    this.loadMore()
  },

  goDetail(e) {
    const id = e.detail && e.detail.id
    if (!id) return
    wx.navigateTo({ url: '/pages/record-detail/record-detail?logicalRecordId=' + id })
  }
})
