const api = require('../../utils/api')
const fmt = require('../../utils/format')

const PERIOD_TYPES = ['month', 'year']
const DIRECTIONS = ['expense', 'income']

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    periodTypeLabels: ['按月', '按年'],
    periodTypeIndex: 0,
    periodKey: '',
    rows: [],
    categories: { income: [], expense: [] },
    newDirectionLabels: ['支出预算', '收入预算'],
    newDirectionIndex: 0,
    newCategoryLabels: ['总预算（该方向全部）'],
    newCategoryIds: [''],
    newCategoryIndex: 0,
    newAmount: '',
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
    this.setData({
      ledgerId: app.globalData.ledgerId,
      periodKey: this.data.periodKey || fmt.currentMonth()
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
    return PERIOD_TYPES[this.data.periodTypeIndex]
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
  switchPeriodType(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const key = idx === 0 ? fmt.currentMonth() : fmt.currentYear()
    this.setData({ periodTypeIndex: idx, periodKey: key })
    this.loadRows()
  },
  onPeriodKey(e) {
    this.setData({ periodKey: e.detail.value })
    this.loadRows()
  },
  loadRows() {
    const id = this.data.ledgerId
    const pt = this.currentPeriodType()
    const pk = this.data.periodKey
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
      this.setData({ rows: this.markYellow(rows), error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  buildRow(direction, categoryId, amount, act) {
    const catName = this.findCategoryName(direction, categoryId)
    const parentId = act ? act.parentCategoryId : null
    return {
      key: direction + '|' + (categoryId || ''),
      direction,
      directionText: direction === 'income' ? '收入' : '支出',
      categoryId: categoryId || '',
      categoryName: categoryId ? (act && act.categoryName ? act.categoryName : catName) : '总预算',
      categoryPath: catName,
      inputAmount: fmt.fenToYuan(amount),
      budgetText: fmt.fenToYuan(act ? act.budgetAmount : amount),
      actualText: act ? fmt.fenToYuan(act.actualAmount) : '0.00',
      diffText: act ? fmt.fenToYuan(act.diff) : '0.00',
      ratioText: act && act.ratio !== null && act.ratio !== undefined ? (Number(act.ratio) * 100).toFixed(1) + '%' : '—',
      exceeded: act ? !!act.exceeded : false,
      parentExceeded: false,
      parentId: parentId || '',
      warnYellow: false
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
  onRowAmount(e) {
    const idx = Number(e.currentTarget.dataset.index)
    this.setData({ ['rows[' + idx + '].inputAmount']: e.detail.value, error: '' })
  },
  clearRow(e) {
    const idx = Number(e.currentTarget.dataset.index)
    this.setData({ ['rows[' + idx + '].inputAmount']: '0', error: '' })
  },
  onNewDirection(e) {
    this.setData({ newDirectionIndex: Number(e.detail.value) }, () => this.refreshNewCats())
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
      rows[i] = Object.assign({}, rows[i], { inputAmount: fmt.fenToYuan(fen) })
      this.setData({ rows, newAmount: '', error: '' })
    } else {
      const row = this.buildRow(direction, categoryId || null, fen, null)
      rows.push(row)
      this.setData({ rows, newAmount: '', error: '' })
    }
    wx.showToast({ title: '已加入待保存列表，请点击保存', icon: 'none' })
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
    const body = { periodType: this.currentPeriodType(), periodKey: this.data.periodKey, items }
    api.putBudgets(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '预算已保存', icon: 'success' })
      this.loadRows()
    }).catch((err) => this.setData({ error: err.message || '保存失败' }))
  }
})
