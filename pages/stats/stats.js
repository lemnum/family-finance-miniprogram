const api = require('../../utils/api')
const fmt = require('../../utils/format')

function safeNum(v) {
  return typeof v === 'number' && !isNaN(v) ? v : 0
}

Page({
  data: {
    ledgerId: '',
    loading: false,
    error: '',
    // 期间
    periodMode: 'month',
    period: fmt.currentMonth(),
    periodLabel: fmt.monthLabel(fmt.currentMonth()),
    // 视图
    tab: 'chart',
    // 筛选（已应用）
    ownerLabels: ['全部成员'],
    ownerIds: [''],
    ownerIndex: 0,
    categoryLabels: ['全部类别'],
    categoryIds: [''],
    categoryIndex: 0,
    tagLabels: ['全部标签'],
    tagIds: [''],
    tagIndex: 0,
    expenseBasis: 'cash',
    filterCount: 0,
    activeChips: [],
    // 草稿
    showFilter: false,
    dOwnerIndex: 0,
    dCategoryIndex: 0,
    dTagIndex: 0,
    dBasis: 'cash',
    // 口径弹层
    showBasisSheet: false,
    // 汇总
    summary: {
      incomeYuan: '¥0.00', expenseYuan: '¥0.00', netYuan: '¥0.00',
      cashYuan: '¥0.00', accountingYuan: '¥0.00', refundYuan: '¥0.00',
      principalYuan: '¥0.00', interestYuan: '¥0.00', lossYuan: '¥0.00'
    },
    basisNote: '现金流全额 · 其中还本 ¥0.00 · 退款抵减 ¥0.00 · 投资亏损 ¥0.00',
    // 圆环
    direction: 'expense',
    categoryItems: [],
    categoryTotalYuan: '¥0.00',
    donutCenterAmount: '¥0.00',
    activeCategory: '',
    // 趋势
    granularity: 'month',
    trendPoints: [],
    trendMax: 0,
    activeTrendIndex: -1,
    activeTrend: null,
    // 成员
    rankMode: 'expense',
    ownerRows: [],
    // 财产
    property: {
      netWorthYuan: '¥0.00', activeTotalYuan: '¥0.00', illiquidTotalYuan: '¥0.00',
      liabilityTotalYuan: '¥0.00', accounts: [], assets: [], liabilities: []
    },
    // 预算
    budgetRows: [],
    // 下钻
    showDrill: false,
    drill: { title: '', summaryText: '', items: [] }
  },

  onLoad() {
    this.colorMap = {}
    this.optionsLoaded = false
    this.ownerRaw = []
    this.categoryRaw = []
    this._donutTimer = null
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setSelected(2)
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
    let changed = ledgerId !== this.data.ledgerId
    const intent = app.globalData.statsIntent
    if (intent) {
      app.globalData.statsIntent = null
      const period = intent.period || fmt.currentMonth()
      this.setData({
        periodMode: 'month',
        period,
        periodLabel: fmt.monthLabel(period),
        direction: intent.direction === 'income' ? 'income' : 'expense',
        granularity: 'month'
      })
      changed = true
    }
    if (changed) {
      this.optionsLoaded = false
      this.ownerRaw = []
      this.categoryRaw = []
      this.setData({ ledgerId })
      this.loadOptions().then(() => {
        this.optionsLoaded = true
        this.applyChipsFromData()
        this.reloadAll()
      })
    } else {
      this.reloadAll()
    }
  },

  onPullDownRefresh() {
    this.reloadAll().finally(() => wx.stopPullDownRefresh())
  },

  loadOptions() {
    const id = this.data.ledgerId
    return Promise.all([
      api.members(id, 'active').catch(() => []),
      api.categories(id, true).catch(() => ({ income: [], expense: [] })),
      api.tags(id).catch(() => [])
    ]).then(([members, cats, tags]) => {
      const catObj = cats || { income: [], expense: [] }
      this.colorMap = fmt.buildCategoryMap(catObj)
      const leaves = fmt.flattenLeaves(catObj.income || [], '', []).concat(fmt.flattenLeaves(catObj.expense || [], '', []))
        .filter((c) => c.status !== 'disabled')
      this.setData({
        ownerLabels: ['全部成员'].concat((members || []).map((m) => m.nickname || m.username)),
        ownerIds: [''].concat((members || []).map((m) => m.userId)),
        categoryLabels: ['全部类别'].concat(leaves.map((c) => (c.direction === 'income' ? '[收] ' : '[支] ') + c.label)),
        categoryIds: [''].concat(leaves.map((c) => c.id)),
        tagLabels: ['全部标签'].concat((tags || []).map((t) => t.name)),
        tagIds: [''].concat((tags || []).map((t) => t.id))
      })
    })
  },

  periodRange() {
    return this.data.periodMode === 'year' ? fmt.yearRange(this.data.period) : fmt.monthRange(this.data.period)
  },

  filterParams() {
    const d = this.data
    const range = this.periodRange()
    const p = {}
    if (range.dateFrom) p.dateFrom = range.dateFrom
    if (range.dateTo) p.dateTo = range.dateTo
    const owner = d.ownerIds[d.ownerIndex]
    if (owner) p.ownerUserId = owner
    const cat = d.categoryIds[d.categoryIndex]
    if (cat) p.categoryId = cat
    const tag = d.tagIds[d.tagIndex]
    if (tag) p.tagId = tag
    return p
  },

  applyChipsFromData() {
    const d = this.data
    const chips = []
    if (d.ownerIndex > 0) chips.push({ key: 'owner', label: '成员 ' + d.ownerLabels[d.ownerIndex] })
    if (d.categoryIndex > 0) chips.push({ key: 'category', label: '类别 ' + d.categoryLabels[d.categoryIndex] })
    if (d.tagIndex > 0) chips.push({ key: 'tag', label: '标签 ' + d.tagLabels[d.tagIndex] })
    if (d.expenseBasis === 'accounting') chips.push({ key: 'basis', label: '会计口径' })
    this.setData({ activeChips: chips, filterCount: chips.length })
  },

  updateBasisNote() {
    const s = this.data.summary
    if (this.data.expenseBasis === 'accounting') {
      this.setData({ basisNote: '会计口径（还款仅计利息）· 其中还本 ' + s.principalYuan + ' · 投资亏损 ' + s.lossYuan })
    } else {
      this.setData({ basisNote: '现金流全额 · 其中还本 ' + s.principalYuan + ' · 退款抵减 ' + s.refundYuan + ' · 投资亏损 ' + s.lossYuan })
    }
  },

  reloadAll() {
    this.loadSummary()
    this.loadByCategory()
    this.loadTrend()
    this.loadByOwner()
    this.loadProperty()
    this.loadBudget()
    return Promise.resolve()
  },

  loadSummary() {
    const params = Object.assign({ expenseBasis: this.data.expenseBasis }, this.filterParams())
    return api.statsSummary(this.data.ledgerId, params).then((s) => {
      const summary = {
        incomeYuan: fmt.yuan(s.income),
        expenseYuan: fmt.yuan(s.expense),
        netYuan: fmt.yuan(s.net),
        cashYuan: fmt.yuan(s.expenseCash),
        accountingYuan: fmt.yuan(s.expenseAccounting),
        refundYuan: fmt.yuan(s.refundTotal),
        principalYuan: fmt.yuan(s.principalPortion),
        interestYuan: fmt.yuan(s.interestPortion),
        lossYuan: fmt.yuan(s.investmentLoss)
      }
      this.setData({ summary, error: '' }, () => this.updateBasisNote())
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },

  loadByCategory() {
    const d = this.data
    const params = Object.assign({
      direction: d.direction,
      expenseBasis: d.expenseBasis
    }, this.filterParams())
    return api.statsByCategory(d.ledgerId, params).then((res) => {
      const items = (res.items || []).map((it) => ({
        id: it.categoryId || 'none',
        categoryId: it.categoryId || '',
        name: it.name || '未分类',
        path: it.path || '',
        color: it.color || fmt.pickColor(it.name || '未分类'),
        netFen: safeNum(it.netAmount),
        netYuan: fmt.yuan(it.netAmount),
        amountYuan: fmt.yuan(it.amount),
        refundYuan: fmt.yuan(it.refundAmount),
        hasRefund: safeNum(it.refundAmount) > 0,
        count: it.recordCount || 0,
        ratio: safeNum(it.ratio),
        ratioText: (safeNum(it.ratio) * 100).toFixed(1) + '%'
      }))
      this.categoryRaw = items
      const totalYuan = fmt.yuan(res.total)
      this.setData({
        categoryItems: items,
        categoryTotalYuan: totalYuan,
        donutCenterAmount: totalYuan,
        activeCategory: ''
      }, () => {
        if (this.data.tab === 'chart') wx.nextTick(() => this.drawDonut())
      })
    }).catch(fmt.toastError)
  },

  drawDonut() {
    const query = wx.createSelectorQuery()
    query.select('#donut').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = (wx.getSystemInfoSync().pixelRatio) || 2
      const w = res[0].width
      const h = res[0].height
      if (!w || !h) return
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)
      const cx = w / 2
      const cy = h / 2
      const r = Math.min(w, h) / 2 - Math.max(9, w * 0.06)
      const lw = r * 0.4
      // 底环
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.strokeStyle = '#eef0f5'
      ctx.lineWidth = lw
      ctx.stroke()
      const items = this.data.categoryItems || []
      const total = items.reduce((s, it) => s + Math.max(0, Number(it.netFen || 0)), 0)
      if (!items.length || total <= 0) return
      let start = -Math.PI / 2
      items.forEach((it, idx) => {
        const val = Math.max(0, Number(it.netFen || 0))
        if (val <= 0) return
        const angle = (val / total) * Math.PI * 2
        const gap = items.length > 1 ? Math.min(0.035, angle * 0.16) : 0
        ctx.beginPath()
        ctx.arc(cx, cy, r, start + gap / 2, start + angle - gap / 2)
        ctx.strokeStyle = it.color || fmt.PALETTE[idx % fmt.PALETTE.length]
        ctx.lineWidth = lw
        ctx.stroke()
        start += angle
      })
    })
  },

  loadTrend() {
    const d = this.data
    const params = Object.assign({ granularity: d.granularity, expenseBasis: d.expenseBasis }, this.filterParams())
    if (d.granularity === 'day') {
      const range = d.periodMode === 'year' ? fmt.monthRange(fmt.currentMonth()) : fmt.monthRange(d.period)
      params.dateFrom = range.dateFrom
      params.dateTo = range.dateTo
    } else {
      delete params.dateFrom
      delete params.dateTo
    }
    return api.statsTrend(d.ledgerId, params).then((res) => {
      const raw = res.points || []
      let max = 0
      raw.forEach((p) => {
        max = Math.max(max, safeNum(p.income), safeNum(p.expense))
      })
      const MAX_H = 120
      const points = raw.map((p, i) => {
        const income = safeNum(p.income)
        const expense = safeNum(p.expense)
        let label = p.key || ''
        let fullLabel = p.key || ''
        if (d.granularity === 'month') {
          const mm = String(p.key || '').slice(5)
          label = Number(mm) + '月'
          fullLabel = fmt.monthLabel(p.key)
        } else {
          label = String(Number(String(p.key || '').slice(8, 10)))
          fullLabel = p.key
        }
        const showLabel = d.granularity === 'month' ? true : (i % 5 === 0 || i === raw.length - 1)
        return {
          key: p.key,
          label,
          fullLabel,
          income,
          expense,
          net: safeNum(p.net),
          incomeYuan: fmt.yuan(income),
          expenseYuan: fmt.yuan(expense),
          netYuan: fmt.yuan(p.net),
          incomeH: max > 0 ? Math.round((income / max) * MAX_H) : 0,
          expenseH: max > 0 ? Math.round((expense / max) * MAX_H) : 0,
          showLabel
        }
      })
      const last = points.length - 1
      const active = last >= 0 ? points[last] : null
      this.setData({
        trendPoints: points,
        trendMax: max,
        activeTrendIndex: last,
        activeTrend: active ? {
          label: active.fullLabel,
          incomeYuan: active.incomeYuan,
          expenseYuan: active.expenseYuan,
          netYuan: active.netYuan
        } : null
      })
    }).catch(fmt.toastError)
  },

  loadByOwner() {
    const d = this.data
    const params = Object.assign({ expenseBasis: d.expenseBasis }, this.filterParams())
    return api.statsByOwner(d.ledgerId, params).then((res) => {
      this.ownerRaw = (res.items || []).map((it) => ({
        key: it.ownerUserId || 'public',
        name: it.ownerName || '公共支出',
        expFen: safeNum(it.expense),
        incFen: safeNum(it.income),
        count: it.recordCount || 0
      }))
      this.renderOwnerRows()
    }).catch(fmt.toastError)
  },

  renderOwnerRows() {
    const mode = this.data.rankMode
    const palette = fmt.PALETTE
    const rows = this.ownerRaw.map((r) => ({ key: r.key, name: r.name, count: r.count, val: mode === 'income' ? r.incFen : r.expFen }))
    const total = rows.reduce((s, r) => s + Math.max(0, r.val), 0)
    rows.sort((a, b) => b.val - a.val)
    const mapped = rows.map((r, i) => {
      const pct = total > 0 ? (Math.max(0, r.val) / total) * 100 : 0
      const color = palette[i % palette.length]
      return {
        key: r.key,
        name: r.name,
        initial: String(r.name || '·').slice(0, 1),
        color,
        bg: '#f1f4ff',
        valueYuan: fmt.yuan(r.val),
        pctText: pct.toFixed(0) + '%',
        pct: Math.max(2, Math.round(pct)),
        count: r.count
      }
    })
    this.setData({ ownerRows: mapped })
  },

  loadProperty() {
    return api.statsProperty(this.data.ledgerId).then((p) => {
      const accounts = (p.accounts || []).map((a) => ({
        id: a.id,
        name: a.name,
        typeText: fmt.ACCOUNT_TYPE_LABEL[a.type] || a.type,
        tailNo: a.tailNo || '',
        balanceYuan: fmt.yuan(a.balance),
        negative: Number(a.balance) < 0
      }))
      const assets = (p.assets || []).map((a) => ({
        id: a.id,
        name: a.name,
        typeText: fmt.ASSET_TYPE_LABEL[a.assetType] || a.assetType,
        unitsText: (a.remainingUnits || 0) + '/' + (a.totalUnits || 0),
        costYuan: fmt.yuan(a.remainingCost),
        excluded: !!a.excludeFromNetWorth
      }))
      const liabilities = (p.liabilities || []).map((l) => ({
        id: l.id,
        name: l.name,
        typeText: fmt.LIABILITY_TYPE_LABEL[l.liabilityType] || l.liabilityType,
        principalYuan: fmt.yuan(l.remainingPrincipal)
      }))
      this.setData({
        property: {
          netWorthYuan: fmt.yuan(p.netWorth),
          activeTotalYuan: fmt.yuan(p.activeTotal),
          illiquidTotalYuan: fmt.yuan(p.illiquidTotal),
          liabilityTotalYuan: fmt.yuan(p.liabilityTotal),
          accounts, assets, liabilities
        }
      })
    }).catch(() => {})
  },

  loadBudget() {
    const d = this.data
    const periodType = d.periodMode === 'year' ? 'year' : 'month'
    const periodKey = d.period
    return api.budgetVsActual(d.ledgerId, { periodType, periodKey }).then((vs) => {
      const items = (vs && vs.items) || []
      const totalExceeded = {}
      items.forEach((it) => {
        if (!it.categoryId) totalExceeded[it.direction] = !!it.exceeded
      })
      const rows = items.map((it) => {
        const budget = safeNum(it.budgetAmount)
        const actual = safeNum(it.actualAmount)
        const ratio = budget > 0 ? actual / budget : 0
        const exceeded = !!it.exceeded
        const warnYellow = !!it.categoryId && exceeded && !totalExceeded[it.direction]
        let barClass = 'ok'
        if (exceeded) barClass = 'danger'
        else if (ratio >= 0.8) barClass = 'warn'
        if (warnYellow) barClass = 'warn'
        return {
          key: it.direction + '|' + (it.categoryId || ''),
          title: (it.direction === 'income' ? '收入 · ' : '') + (it.categoryName || '总预算'),
          actualYuan: fmt.yuan(actual),
          budgetYuan: fmt.yuan(budget),
          diffYuan: fmt.yuan(it.diff),
          ratioText: it.ratio === null || it.ratio === undefined ? '—' : (Number(it.ratio) * 100).toFixed(1) + '%',
          pct: Math.max(4, Math.min(100, Math.round(ratio * 100))),
          barClass,
          exceeded,
          warnYellow
        }
      })
      this.setData({ budgetRows: rows })
    }).catch(() => {})
  },

  // ---------- 期间 ----------
  prevPeriod() {
    const d = this.data
    this.changePeriod(d.periodMode === 'year' ? String(Number(d.period) - 1) : fmt.monthAdd(d.period, -1))
  },
  nextPeriod() {
    const d = this.data
    this.changePeriod(d.periodMode === 'year' ? String(Number(d.period) + 1) : fmt.monthAdd(d.period, 1))
  },
  onPeriodPick(e) {
    if (e.detail && e.detail.value) this.changePeriod(e.detail.value)
  },
  changePeriod(period) {
    const label = this.data.periodMode === 'year' ? period + '年' : fmt.monthLabel(period)
    this.setData({ period, periodLabel: label }, () => this.reloadAll())
  },
  switchPeriodMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === this.data.periodMode) return
    if (mode === 'year') {
      const y = String(fmt.parseMonth(this.data.period).y || new Date().getFullYear())
      this.setData({ periodMode: 'year', period: y, periodLabel: y + '年', granularity: 'month' }, () => this.reloadAll())
    } else {
      const m = fmt.currentMonth()
      this.setData({ periodMode: 'month', period: m, periodLabel: fmt.monthLabel(m), granularity: 'month' }, () => this.reloadAll())
    }
  },

  // ---------- 视图切换 ----------
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.tab) return
    this.setData({ tab }, () => {
      if (tab === 'chart') wx.nextTick(() => this.drawDonut())
    })
  },

  switchDirection(e) {
    const dir = e.currentTarget.dataset.dir
    if (dir === this.data.direction) return
    this.setData({ direction: dir, activeCategory: '' }, () => this.loadByCategory())
  },

  switchGranularity(e) {
    const g = e.currentTarget.dataset.g
    if (g === this.data.granularity) return
    if (g === 'day' && this.data.periodMode === 'year') return
    this.setData({ granularity: g }, () => this.loadTrend())
  },

  selectTrend(e) {
    const index = Number(e.currentTarget.dataset.index)
    const p = this.data.trendPoints[index]
    if (!p) return
    this.setData({
      activeTrendIndex: index,
      activeTrend: {
        label: p.fullLabel,
        incomeYuan: p.incomeYuan,
        expenseYuan: p.expenseYuan,
        netYuan: p.netYuan
      }
    })
  },

  switchRankMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === this.data.rankMode) return
    this.setData({ rankMode: mode }, () => this.renderOwnerRows())
  },

  // ---------- 类别下钻 ----------
  openCategoryDrill(e) {
    const id = e.currentTarget.dataset.id
    const item = this.categoryRaw.find((c) => c.id === id)
    if (!item) return
    const d = this.data
    const params = Object.assign({
      scope: 'effective',
      businessType: d.direction,
      page: 1,
      size: 30
    }, this.filterParams())
    if (item.categoryId) params.categoryId = item.categoryId
    this.setData({ activeCategory: id })
    api.records(d.ledgerId, params).then((res) => {
      const items = (res.items || []).map((r, i) => {
        const it = fmt.recordItem(r, this.colorMap)
        it.key = r.id + '|' + i
        return it
      })
      this.setData({
        showDrill: true,
        drill: {
          title: item.name + ' · ' + item.ratioText,
          summaryText: d.periodLabel + ' · 净额 ' + item.netYuan + ' · ' + item.count + ' 笔' + (item.hasRefund ? ' · 退款 ' + item.refundYuan : ''),
          items
        }
      })
    }).catch(fmt.toastError)
  },
  closeDrill() {
    this.setData({ showDrill: false, activeCategory: '' })
  },
  goDrillDetail(e) {
    const id = e.detail && e.detail.id
    if (!id) return
    this.setData({ showDrill: false, activeCategory: '' })
    wx.navigateTo({ url: '/pages/record-detail/record-detail?logicalRecordId=' + id })
  },

  // ---------- 口径弹层 ----------
  openBasisSheet() {
    this.setData({ showBasisSheet: true })
  },
  closeBasisSheet() {
    this.setData({ showBasisSheet: false })
  },
  setBasisCash() {
    if (this.data.expenseBasis === 'cash') {
      this.setData({ showBasisSheet: false })
      return
    }
    this.setData({ expenseBasis: 'cash', showBasisSheet: false }, () => {
      this.applyChipsFromData()
      this.reloadAll()
    })
  },
  setBasisAccounting() {
    if (this.data.expenseBasis === 'accounting') {
      this.setData({ showBasisSheet: false })
      return
    }
    this.setData({ expenseBasis: 'accounting', showBasisSheet: false }, () => {
      this.applyChipsFromData()
      this.reloadAll()
    })
  },

  // ---------- 筛选抽屉 ----------
  openFilter() {
    const d = this.data
    this.setData({
      showFilter: true,
      dOwnerIndex: d.ownerIndex,
      dCategoryIndex: d.categoryIndex,
      dTagIndex: d.tagIndex,
      dBasis: d.expenseBasis
    })
  },
  closeFilter() {
    this.setData({ showFilter: false })
  },
  onDraftOwner(e) { this.setData({ dOwnerIndex: Number(e.detail.value) }) },
  onDraftCategory(e) { this.setData({ dCategoryIndex: Number(e.detail.value) }) },
  onDraftTag(e) { this.setData({ dTagIndex: Number(e.detail.value) }) },
  setDraftBasis(e) { this.setData({ dBasis: e.currentTarget.dataset.basis }) },
  resetDraft() {
    this.setData({ dOwnerIndex: 0, dCategoryIndex: 0, dTagIndex: 0, dBasis: 'cash' })
  },
  applyFilter() {
    this.setData({
      ownerIndex: this.data.dOwnerIndex,
      categoryIndex: this.data.dCategoryIndex,
      tagIndex: this.data.dTagIndex,
      expenseBasis: this.data.dBasis,
      showFilter: false
    }, () => {
      this.applyChipsFromData()
      this.reloadAll()
    })
  },
  removeChip(e) {
    const key = e.currentTarget.dataset.key
    const patch = {}
    if (key === 'owner') patch.ownerIndex = 0
    else if (key === 'category') patch.categoryIndex = 0
    else if (key === 'tag') patch.tagIndex = 0
    else if (key === 'basis') patch.expenseBasis = 'cash'
    this.setData(patch, () => {
      this.applyChipsFromData()
      this.reloadAll()
    })
  },
  resetFilters() {
    this.setData({ ownerIndex: 0, categoryIndex: 0, tagIndex: 0, expenseBasis: 'cash' }, () => {
      this.applyChipsFromData()
      this.reloadAll()
    })
  },

  // ---------- 跳转 ----------
  goBudgets() {
    wx.navigateTo({ url: '/pages/budgets/budgets?period=' + this.data.period })
  },
  goAccountsAccount() {
    wx.navigateTo({ url: '/pages/accounts/accounts?tab=account' })
  },
  goAccountsAsset() {
    wx.navigateTo({ url: '/pages/accounts/accounts?tab=asset' })
  },
  goAccountsLiability() {
    wx.navigateTo({ url: '/pages/accounts/accounts?tab=liability' })
  }
})
