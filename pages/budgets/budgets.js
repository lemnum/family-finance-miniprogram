const api = require('../../utils/api')
const fmt = require('../../utils/format')

const PERIOD_TYPES = ['month', 'year']
const DIRECTIONS = ['expense', 'income']

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    periodMode: 'month',
    period: '',
    periodLabel: '',
    periodTypeIndex: 0,
    editMode: false,
    showAddSheet: false,
    rows: [],
    categories: { income: [], expense: [] },
    newDirectionLabels: ['支出预算', '收入预算'],
    newDirectionIndex: 0,
    newCategoryLabels: ['总预算（该方向全部）'],
    newCategoryIds: [''],
    newCategoryIndex: 0,
    newAmount: '',
    summary: {
      expBudgetText: '0.00',
      expActualText: '0.00',
      incBudgetText: '0.00',
      incActualText: '0.00',
      overCount: 0
    },
    error: ''
  },

  onLoad(query) {
    const p = (query && query.period) || ''
    if (/^\d{4}$/.test(p)) {
      this.setData({ periodMode: 'year', period: p, periodTypeIndex: 1 })
    } else if (/^\d{4}-\d{2}$/.test(p)) {
      this.setData({ periodMode: 'month', period: p, periodTypeIndex: 0 })
    }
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
    const id = app.globalData.ledgerId
    const mode = this.data.periodMode || 'month'
    const period = this.data.period || (mode === 'year' ? fmt.currentYear() : fmt.currentMonth())
    this.setData({
      ledgerId: id,
      period,
      periodLabel: mode === 'year' ? period + ' 年' : fmt.monthLabel(period)
    })
    this.loadLedger()
    this.loadCategories().then(() => {
      this.refreshNewCats()
      this.loadRows()
    })
  },

  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('budget.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },

  loadCategories() {
    return api.categories(this.data.ledgerId).then((cats) => {
      this.setData({ categories: cats || { income: [], expense: [] } })
    }).catch(fmt.toastError)
  },

  currentPeriodType() {
    return PERIOD_TYPES[this.data.periodMode === 'year' ? 1 : 0]
  },

  refreshNewCats() {
    const dir = DIRECTIONS[this.data.newDirectionIndex]
    const leaves = fmt.flattenLeaves((this.data.categories || {})[dir] || [], '', []).filter((c) => c.status !== 'disabled')
    this.setData({
      newCategoryLabels: ['总预算（该方向全部）'].concat(leaves.map((c) => c.label)),
      newCategoryIds: [''].concat(leaves.map((c) => c.id)),
      newCategoryIndex: 0
    })
  },

  // ------------------------------------------------------------------ 期间切换

  switchPeriodMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === this.data.periodMode) return
    if (mode === 'year') {
      this.setData({
        periodMode: 'year',
        periodTypeIndex: 1,
        period: fmt.currentYear(),
        periodLabel: fmt.currentYear() + ' 年',
        editMode: false
      })
    } else {
      const cur = fmt.currentMonth()
      this.setData({
        periodMode: 'month',
        periodTypeIndex: 0,
        period: cur,
        periodLabel: fmt.monthLabel(cur),
        editMode: false
      })
    }
    this.loadRows()
  },

  prevPeriod() {
    const p = this.data.period
    if (this.data.periodMode === 'year') {
      const y = String(Number(p) - 1)
      this.setData({ period: y, periodLabel: y + ' 年', editMode: false })
    } else {
      const m = fmt.monthAdd(p, -1)
      this.setData({ period: m, periodLabel: fmt.monthLabel(m), editMode: false })
    }
    this.loadRows()
  },

  nextPeriod() {
    const p = this.data.period
    if (this.data.periodMode === 'year') {
      const y = String(Number(p) + 1)
      this.setData({ period: y, periodLabel: y + ' 年', editMode: false })
    } else {
      const m = fmt.monthAdd(p, 1)
      this.setData({ period: m, periodLabel: fmt.monthLabel(m), editMode: false })
    }
    this.loadRows()
  },

  onPeriodPick(e) {
    const v = e.detail.value
    if (!v) return
    const isYear = this.data.periodMode === 'year'
    this.setData({
      period: v,
      periodLabel: isYear ? v + ' 年' : fmt.monthLabel(v),
      editMode: false
    })
    this.loadRows()
  },

  // ------------------------------------------------------------------ 行

  loadRows() {
    const id = this.data.ledgerId
    const pt = this.currentPeriodType()
    const pk = this.data.period
    if (!pk) return
    Promise.all([
      api.budgets(id, pt, pk),
      api.budgetVsActual(id, { periodType: pt, periodKey: pk })
    ]).then(([budgets, vs]) => {
      const actualMap = {}
      ;((vs && vs.items) || []).forEach((it) => {
        actualMap[it.direction + '|' + (it.categoryId || '')] = it
      })
      const rows = (budgets || []).map((b) => {
        const key = b.direction + '|' + (b.categoryId || '')
        const act = actualMap[key] || null
        return this.buildRow(b.direction, b.categoryId, b.amount, act)
      })
      const marked = this.markYellow(rows)
      const summary = this.buildSummary(marked)
      this.setData({ rows: marked, summary, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },

  buildRow(direction, categoryId, amount, act) {
    const catName = this.findCategoryName(direction, categoryId)
    const parentId = act ? act.parentCategoryId : null
    const budgetFen = act ? Number(act.budgetAmount || 0) : Number(amount || 0)
    const actualFen = act ? Number(act.actualAmount || 0) : 0
    const percent = budgetFen > 0 ? Math.min(100, Math.round((actualFen / budgetFen) * 100)) : 0
    const overspend = budgetFen - actualFen
    return {
      key: direction + '|' + (categoryId || ''),
      direction,
      directionText: direction === 'income' ? '收入' : '支出',
      categoryId: categoryId || '',
      categoryName: categoryId ? (act && act.categoryName ? act.categoryName : catName) : '总预算',
      categoryPath: catName,
      budgetFen,
      actualFen,
      inputAmount: fmt.fenToYuan(amount),
      budgetText: fmt.money(budgetFen),
      actualText: fmt.money(actualFen),
      diffText: fmt.money(act ? act.diff : 0),
      remainText: fmt.money(overspend),
      percent,
      ratioText: act && act.ratio !== null && act.ratio !== undefined ? (Number(act.ratio) * 100).toFixed(1) + '%' : '—',
      exceeded: act ? !!act.exceeded : false,
      parentExceeded: false,
      parentId: parentId || '',
      warnYellow: false
    }
  },

  buildSummary(rows) {
    const sum = { expBudget: 0, expActual: 0, incBudget: 0, incActual: 0, overCount: 0 }
    rows.forEach((r) => {
      const b = fmt.yuanToFen(r.inputAmount)
      const bf = isNaN(b) ? 0 : b
      const af = Number(r.actualFen || 0)
      if (r.direction === 'income') {
        sum.incBudget += bf
        sum.incActual += af
      } else {
        sum.expBudget += bf
        sum.expActual += af
        if (r.exceeded) sum.overCount += 1
      }
    })
    return {
      expBudgetText: fmt.money(sum.expBudget),
      expActualText: fmt.money(sum.expActual),
      incBudgetText: fmt.money(sum.incBudget),
      incActualText: fmt.money(sum.incActual),
      overCount: sum.overCount
    }
  },

  findCategoryName(direction, categoryId) {
    if (!categoryId) return ''
    const leaves = fmt.flattenLeaves((this.data.categories || {})[direction] || [], '', [])
    const hit = leaves.find((c) => c.id === categoryId)
    return hit ? hit.label : ''
  },

  markYellow(rows) {
    // 子超父标黄：子行自身超支但同方向总预算行未超支
    const totalExceeded = {}
    rows.forEach((r) => {
      if (!r.categoryId) totalExceeded[r.direction] = r.exceeded
    })
    return rows.map((r) => Object.assign({}, r, {
      warnYellow: !!r.categoryId && r.exceeded && !totalExceeded[r.direction]
    }))
  },

  // ------------------------------------------------------------------ 编辑模式

  toggleEdit() {
    if (!this.data.canWrite || this.data.archived) return
    this.setData({ editMode: !this.data.editMode, error: '' })
    if (this.data.editMode) this.loadRows()
  },

  onRowAmount(e) {
    const idx = Number(e.currentTarget.dataset.index)
    this.setData({ ['rows[' + idx + '].inputAmount']: e.detail.value, error: '' })
  },

  clearRow(e) {
    const idx = Number(e.currentTarget.dataset.index)
    this.setData({ ['rows[' + idx + '].inputAmount']: '0', error: '' })
  },

  openAddSheet() {
    if (!this.data.canWrite || this.data.archived) return
    this.refreshNewCats()
    this.setData({ showAddSheet: true, newAmount: '', error: '' })
  },

  closeAddSheet() {
    this.setData({ showAddSheet: false })
  },

  onNewDirection(e) {
    this.setData({ newDirectionIndex: Number(e.currentTarget.dataset.index) }, () => this.refreshNewCats())
  },

  onNewCategory(e) { this.setData({ newCategoryIndex: Number(e.detail.value) }) },

  onNewAmount(e) { this.setData({ newAmount: e.detail.value, error: '' }) },

  addBudget() {
    const fen = fmt.positiveFen(this.data.newAmount)
    if (isNaN(fen)) return this.setData({ error: '预算金额需大于 0，最多两位小数' })
    const direction = DIRECTIONS[this.data.newDirectionIndex]
    const categoryId = this.data.newCategoryIds[this.data.newCategoryIndex] || ''
    const key = direction + '|' + categoryId
    const rows = this.data.rows.slice()
    const i = rows.findIndex((r) => r.key === key)
    if (i >= 0) {
      const cur = rows[i]
      const af = Number(cur.actualFen || 0)
      rows[i] = Object.assign({}, cur, {
        inputAmount: fmt.fenToYuan(fen),
        budgetFen: fen,
        budgetText: fmt.money(fen),
        percent: fen > 0 ? Math.min(100, Math.round((af / fen) * 100)) : 0
      })
    } else {
      rows.push(Object.assign(this.buildRow(direction, categoryId || null, fen, null), { budgetText: fmt.money(fen) }))
    }
    this.setData({
      rows: this.markYellow(rows),
      summary: this.buildSummary(rows),
      newAmount: '',
      showAddSheet: false,
      error: '',
      editMode: true
    })
    wx.showToast({ title: '已加入列表，点击「保存」生效', icon: 'none' })
  },

  save() {
    if (this.data.archived) return this.setData({ error: '账本已归档，不可修改' })
    const items = []
    for (let i = 0; i < this.data.rows.length; i++) {
      const r = this.data.rows[i]
      const fen = fmt.yuanToFen(r.inputAmount)
      if (isNaN(fen) || fen < 0) return this.setData({ error: '「' + r.categoryName + '」金额格式不正确（≥0，0 表示清除）' })
      items.push({ direction: r.direction, categoryId: r.categoryId || null, amount: fen })
    }
    const body = { periodType: this.currentPeriodType(), periodKey: this.data.period, items }
    api.putBudgets(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '预算已保存', icon: 'success' })
      this.setData({ editMode: false })
      this.loadRows()
    }).catch((err) => this.setData({ error: err.message || '保存失败' }))
  }
})
