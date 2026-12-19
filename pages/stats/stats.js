const api = require('../../utils/api')
const fmt = require('../../utils/format')

function safeNum(v, d) {
  return typeof v === 'number' && !isNaN(v) ? v : (d === undefined ? 0 : d)
}

Page({
  data: {
    ledgerId: '',
    dateFrom: '',
    dateTo: '',
    expenseBasis: 'cash',
    summary: null,
    direction: 'expense',
    categoryItems: [],
    categoryTotalText: '0.00',
    granularity: 'month',
    trendPoints: [],
    ownerItems: [],
    property: null,
    loading: false,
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
    if (!this.data.ledgerId) {
      const m = fmt.currentMonth()
      const parts = m.split('-')
      const last = new Date(Number(parts[0]), Number(parts[1]), 0).getDate()
      this.setData({
        ledgerId: app.globalData.ledgerId,
        dateFrom: m + '-01',
        dateTo: m + '-' + fmt.pad2(last)
      })
    }
    this.reload()
  },
  reload() {
    this.loadSummary()
    this.loadByCategory()
    this.loadTrend()
    this.loadByOwner()
    this.loadProperty()
  },
  filterParams() {
    const p = {}
    if (this.data.dateFrom) p.dateFrom = this.data.dateFrom
    if (this.data.dateTo) p.dateTo = this.data.dateTo
    return p
  },
  onDateFrom(e) {
    this.setData({ dateFrom: e.detail.value })
    this.reload()
  },
  onDateTo(e) {
    this.setData({ dateTo: e.detail.value })
    this.reload()
  },
  switchBasis(e) {
    this.setData({ expenseBasis: e.currentTarget.dataset.basis })
    this.reload()
  },
  switchDirection(e) {
    this.setData({ direction: e.currentTarget.dataset.direction })
    this.loadByCategory()
  },
  switchGranularity(e) {
    this.setData({ granularity: e.currentTarget.dataset.granularity })
    this.loadTrend()
  },
  loadSummary() {
    const params = Object.assign({ expenseBasis: this.data.expenseBasis }, this.filterParams())
    api.statsSummary(this.data.ledgerId, params).then((s) => {
      this.setData({
        summary: {
          incomeText: fmt.fenToYuan(s.income),
          expenseText: fmt.fenToYuan(s.expense),
          netText: fmt.fenToYuan(s.net),
          cashText: fmt.fenToYuan(s.expenseCash),
          accountingText: fmt.fenToYuan(s.expenseAccounting),
          refundText: fmt.fenToYuan(s.refundTotal),
          principalText: fmt.fenToYuan(s.principalPortion),
          interestText: fmt.fenToYuan(s.interestPortion),
          lossText: fmt.fenToYuan(s.investmentLoss),
          recordCount: s.recordCount,
          backfillCount: s.backfillCount,
          expenseBasis: s.expenseBasis
        },
        error: ''
      })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  loadByCategory() {
    const params = Object.assign({
      direction: this.data.direction,
      expenseBasis: this.data.expenseBasis
    }, this.filterParams())
    api.statsByCategory(this.data.ledgerId, params).then((res) => {
      const items = (res.items || []).map((it) => ({
        categoryId: it.categoryId || '',
        name: it.name,
        path: it.path,
        amountText: fmt.fenToYuan(it.amount),
        refundText: fmt.fenToYuan(it.refundAmount),
        netText: fmt.fenToYuan(it.netAmount),
        ratioText: (safeNum(it.ratio) * 100).toFixed(1) + '%',
        ratioPct: Math.min(100, Math.round(safeNum(it.ratio) * 100)),
        recordCount: it.recordCount
      }))
      this.setData({ categoryItems: items, categoryTotalText: fmt.fenToYuan(res.total) })
    }).catch(fmt.toastError)
  },
  loadTrend() {
    const params = { granularity: this.data.granularity, expenseBasis: this.data.expenseBasis }
    if (this.data.granularity === 'day') {
      // day 粒度必须带 dateFrom/dateTo（缺省当前月）
      Object.assign(params, this.filterParams())
    }
    api.statsTrend(this.data.ledgerId, params).then((res) => {
      const points = (res.points || []).map((p) => ({
        key: p.key,
        incomeText: fmt.fenToYuan(p.income),
        expenseText: fmt.fenToYuan(p.expense),
        netText: fmt.fenToYuan(p.net)
      }))
      this.setData({ trendPoints: points })
    }).catch(fmt.toastError)
  },
  loadByOwner() {
    const params = Object.assign({ expenseBasis: this.data.expenseBasis }, this.filterParams())
    api.statsByOwner(this.data.ledgerId, params).then((res) => {
      const items = (res.items || []).map((it) => ({
        ownerUserId: it.ownerUserId || 'public',
        ownerName: it.ownerName,
        incomeText: fmt.fenToYuan(it.income),
        expenseText: fmt.fenToYuan(it.expense),
        netText: fmt.fenToYuan(it.net),
        recordCount: it.recordCount
      }))
      this.setData({ ownerItems: items })
    }).catch(fmt.toastError)
  },
  loadProperty() {
    api.statsProperty(this.data.ledgerId).then((p) => {
      const accounts = (p.accounts || []).map((a) => ({
        id: a.id, name: a.name, typeText: fmt.ACCOUNT_TYPE_LABEL[a.type] || a.type,
        balanceText: fmt.fenToYuan(a.balance)
      }))
      const assets = (p.assets || []).map((a) => ({
        id: a.id, name: a.name, typeText: fmt.ASSET_TYPE_LABEL[a.assetType] || a.assetType,
        unitsText: (a.remainingUnits || 0) + '/' + (a.totalUnits || 0),
        costText: fmt.fenToYuan(a.remainingCost),
        excluded: !!a.excludeFromNetWorth
      }))
      const liabilities = (p.liabilities || []).map((l) => ({
        id: l.id, name: l.name, typeText: fmt.LIABILITY_TYPE_LABEL[l.liabilityType] || l.liabilityType,
        principalText: fmt.fenToYuan(l.remainingPrincipal)
      }))
      this.setData({
        property: {
          activeTotalText: fmt.fenToYuan(p.activeTotal),
          illiquidTotalText: fmt.fenToYuan(p.illiquidTotal),
          liabilityTotalText: fmt.fenToYuan(p.liabilityTotal),
          netWorthText: fmt.fenToYuan(p.netWorth),
          accounts, assets, liabilities
        }
      })
    }).catch(fmt.toastError)
  },
  goBudgets() {
    wx.navigateTo({ url: '/pages/budgets/budgets' })
  },
  goRecords() {
    wx.navigateTo({ url: '/pages/records/records' })
  }
})
