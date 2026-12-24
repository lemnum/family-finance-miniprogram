const api = require('../../utils/api')
const fmt = require('../../utils/format')

function roleTextOf(ledger) {
  if (!ledger) return ''
  if (ledger.isOwner) return '创建者'
  return ledger.myRoleCode === 'auditor' ? '审计者' : '维护者'
}

function mapPending(p) {
  const today = fmt.today()
  const d = String(p.businessDate || '')
  const parts = d.split('-')
  let tag = ''
  let tagClass = ''
  if (d && d < today) {
    tag = '已逾期'
    tagClass = 'overdue'
  } else if (d === today) {
    tag = '今天'
    tagClass = 'today'
  } else if (d) {
    tag = '待记录'
    tagClass = ''
  }
  return {
    id: p.id,
    planName: p.planName || '长期计划',
    categoryName: p.categoryName || '待选类别',
    directionText: p.direction === 'income' ? '收入' : '支出',
    income: p.direction === 'income',
    amountYuan: fmt.yuan(p.amount),
    businessDate: d,
    day: parts.length === 3 ? String(Number(parts[2])) : '·',
    monthDay: parts.length === 3 ? Number(parts[1]) + '月' : '',
    dateTag: tag,
    dateTagClass: tagClass,
    periodText: p.periodNo ? '第' + p.periodNo + '期' : '',
    hasLiability: !!p.liabilityId,
    principalYuan: p.principalAmount === null || p.principalAmount === undefined ? '' : fmt.fenToYuan(p.principalAmount),
    interestYuan: p.interestAmount === null || p.interestAmount === undefined ? '' : fmt.fenToYuan(p.interestAmount),
    amountFen: p.amount
  }
}

Page({
  data: {
    loading: true,
    hasLedger: false,
    archived: false,
    ledgerId: '',
    ledgerName: '',
    meName: '',
    isOwner: false,
    canWriteRecord: false,
    month: fmt.currentMonth(),
    monthText: fmt.monthLabel(fmt.currentMonth()),
    incomeYuan: '¥0.00',
    expenseYuan: '¥0.00',
    netYuan: '¥0.00',
    principalYuan: '¥0.00',
    refundYuan: '¥0.00',
    lossYuan: '¥0.00',
    activeTotalYuan: '¥0.00',
    illiquidTotalYuan: '¥0.00',
    liabilityTotalYuan: '¥0.00',
    netWorthYuan: '¥0.00',
    pendingCount: 0,
    pendings: [],
    budgetRows: [],
    dayGroups: [],
    invites: [],
    error: '',
    ledgerOptions: [],
    showLedgerSheet: false,
    showPendingSheet: false,
    pendingForm: {
      id: '', label: '', amount: '', businessDate: '', hasLiability: false,
      principal: '', interest: ''
    }
  },

  onShow() {
    const app = getApp()
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setSelected(0)
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const me = app.globalData.me || {}
    this.setData({ meName: me.nickname || me.username || '' })
    this.bootstrap()
  },

  onPullDownRefresh() {
    this.bootstrap().finally(() => wx.stopPullDownRefresh())
  },

  bootstrap() {
    const app = getApp()
    api.me().then((me) => {
      app.setLogin(app.globalData.token, me)
      this.setData({ meName: me.nickname || me.username || '' })
    }).catch(() => {})
    return api.ledgers().then((list) => {
      const options = (list || []).map((l) => ({
        id: l.id,
        name: l.name,
        memberCount: l.memberCount,
        roleText: roleTextOf(l),
        status: l.status
      }))
      if (!list || list.length === 0) {
        app.setLedger(null)
        this.ledgerId = ''
        this.lastHome = null
        wx.setNavigationBarTitle({ title: '家庭记账' })
        this.setData({ hasLedger: false, loading: false, ledgerOptions: [], error: '' })
        return null
      }
      const ledger = list.find((l) => l.id === app.globalData.ledgerId) || list[0]
      app.setLedger(ledger)
      this.ledgerId = ledger.id
      const perms = ledger.permissions || []
      wx.setNavigationBarTitle({ title: ledger.name || '家庭记账' })
      this.setData({
        hasLedger: true,
        loading: false,
        ledgerId: ledger.id,
        ledgerName: (ledger.name || '') + (ledger.status === 'archived' ? '（已归档）' : ''),
        archived: ledger.status === 'archived',
        isOwner: !!ledger.isOwner,
        canWriteRecord: perms.indexOf('record.write') >= 0,
        ledgerOptions: options,
        error: ''
      })
      this.loadCategories()
      return this.loadPage(ledger.id, this.data.month)
    }).catch((err) => {
      this.setData({ loading: false, error: err.message || '加载失败' })
      if (err.code === 2001 || err.code === 2002 || err.code === 2003) {
        wx.reLaunch({ url: '/pages/login/login' })
      }
    })
  },

  loadCategories() {
    api.categories(this.ledgerId, true).then((cats) => {
      this.colorMap = fmt.buildCategoryMap(cats)
      if (this.lastHome) this.renderHome(this.lastHome, this.lastBudgetVs, this.lastInvites)
    }).catch(() => {})
  },

  loadPage(ledgerId, month) {
    const tasks = [
      api.home(ledgerId, month),
      api.budgetVsActual(ledgerId, { periodType: 'month', periodKey: month }).catch(() => null),
      api.ledgerInvites().catch(() => [])
    ]
    return Promise.all(tasks).then(([home, budgetVs, invites]) => {
      if (!home) return
      this.lastHome = home
      this.lastBudgetVs = budgetVs
      this.lastInvites = invites || []
      this.renderHome(home, budgetVs, invites || [])
    }).catch((err) => {
      this.setData({ error: err.message || '加载失败' })
    })
  },

  renderHome(home, budgetVs, invites) {
    const colorMap = this.colorMap || {}
    const recs = (home.recentRecords || []).map((r) => fmt.recordItem(r, colorMap))
    recs.sort((a, b) => {
      if (a.businessDate !== b.businessDate) return a.businessDate < b.businessDate ? 1 : -1
      return (b.seq || 0) - (a.seq || 0)
    })
    const groups = []
    const groupMap = {}
    recs.forEach((r) => {
      const key = r.businessDate || ''
      if (!groupMap[key]) {
        groupMap[key] = { date: key, label: fmt.dayLabel(key), outFen: 0, inFen: 0, sumText: '', items: [] }
        groups.push(groupMap[key])
      }
      const g = groupMap[key]
      g.items.push(r)
      if (r.kind === 'expense') g.outFen += Number(r.amount || 0)
      else if (r.kind === 'refund') g.outFen -= Number(r.amount || 0)
      else if (r.kind === 'income') g.inFen += Number(r.amount || 0)
    })
    groups.forEach((g) => {
      const parts = []
      if (g.outFen !== 0) parts.push('支 ' + fmt.yuan(Math.abs(g.outFen)))
      if (g.inFen !== 0) parts.push('收 ' + fmt.yuan(g.inFen))
      g.sumText = parts.join(' · ')
    })

    const pendings = (home.pendings || []).map(mapPending)
    const month = home.month || this.data.month
    this.setData({
      month,
      monthText: fmt.monthLabel(month),
      incomeYuan: fmt.yuan(home.income),
      expenseYuan: fmt.yuan(home.expense),
      netYuan: fmt.yuan(home.net),
      principalYuan: fmt.yuan(home.principalPortion),
      refundYuan: fmt.yuan(home.refundTotal),
      lossYuan: fmt.yuan(home.investmentLoss),
      activeTotalYuan: fmt.yuan(home.property ? home.property.activeTotal : 0),
      illiquidTotalYuan: fmt.yuan(home.property ? home.property.illiquidTotal : 0),
      liabilityTotalYuan: fmt.yuan(home.property ? home.property.liabilityTotal : 0),
      netWorthYuan: fmt.yuan(home.property ? home.property.netWorth : 0),
      pendingCount: home.pendingCount || pendings.length,
      pendings,
      budgetRows: this.buildBudgetRows(budgetVs, home.budgetAlerts || []),
      dayGroups: groups,
      invites: invites || [],
      error: ''
    })
  },

  buildBudgetRows(budgetVs, alerts) {
    const rows = []
    if (budgetVs && budgetVs.items && budgetVs.items.length > 0) {
      const items = budgetVs.items.slice()
      const total = items.filter((it) => !it.categoryId)
      const others = items.filter((it) => it.categoryId)
      const pick = total.slice(0, 2).concat(others.slice(0, 2))
      pick.forEach((it) => {
        const budget = Number(it.budgetAmount || 0)
        const actual = Number(it.actualAmount || 0)
        const ratio = budget > 0 ? actual / budget : 0
        const exceeded = !!it.exceeded || actual > budget
        let barClass = 'ok'
        if (exceeded) barClass = 'danger'
        else if (ratio >= 0.8) barClass = 'warn'
        let tagText = ''
        let tagClass = ''
        if (it.categoryId && exceeded && !total.some((t) => t.direction === it.direction && t.exceeded)) {
          tagText = '子超父'
          tagClass = 'warn'
          barClass = 'warn'
        } else if (exceeded) {
          tagText = '超支'
          tagClass = 'danger'
        }
        rows.push({
          key: it.direction + '|' + (it.categoryId || ''),
          title: (it.direction === 'income' ? '收入 · ' : '') + (it.categoryName || '总预算'),
          tagText,
          tagClass,
          actualYuan: fmt.yuan(actual),
          budgetYuan: fmt.yuan(budget),
          pct: Math.max(4, Math.min(100, Math.round(ratio * 100))),
          barClass
        })
      })
      return rows
    }
    ;(alerts || []).slice(0, 2).forEach((a, i) => {
      rows.push({
        key: a.categoryId || ('alert' + i),
        title: a.categoryName || '总预算',
        tagText: '超支',
        tagClass: 'danger',
        actualYuan: fmt.yuan(a.actualAmount),
        budgetYuan: fmt.yuan(a.budgetAmount),
        pct: 100,
        barClass: 'danger'
      })
    })
    return rows
  },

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
    if (!e.detail || !e.detail.value) return
    this.changeMonth(e.detail.value)
  },

  changeMonth(month) {
    const m = month > fmt.currentMonth() ? fmt.currentMonth() : month
    this.setData({ month: m, monthText: fmt.monthLabel(m) })
    if (this.ledgerId) this.loadPage(this.ledgerId, m)
  },

  openLedgerSheet() {
    this.setData({ showLedgerSheet: true })
  },
  closeLedgerSheet() {
    this.setData({ showLedgerSheet: false })
  },
  switchLedger(e) {
    const id = e.currentTarget.dataset.id
    if (!id || id === this.ledgerId) {
      this.setData({ showLedgerSheet: false })
      return
    }
    api.ledgers().then((list) => {
      const ledger = (list || []).find((l) => l.id === id)
      if (!ledger) return
      getApp().setLedger(ledger)
      this.lastHome = null
      this.setData({ showLedgerSheet: false })
      this.bootstrap()
    }).catch(fmt.toastError)
  },
  goManageLedgers() {
    this.setData({ showLedgerSheet: false })
    wx.navigateTo({ url: '/pages/ledgers/ledgers' })
  },

  confirmPending(e) {
    const id = e.currentTarget.dataset.id
    if (this.data.archived) return wx.showToast({ title: '账本已归档，只读', icon: 'none' })
    fmt.confirmThen('确认入账', '确认后生成正式流水，并自动生成下一笔待办。', () => {
      api.confirmPending(this.ledgerId, id, {}).then(() => {
        wx.showToast({ title: '已入账', icon: 'success' })
        this.bootstrap()
      }).catch(fmt.toastError)
    })
  },

  openPendingEdit(e) {
    if (this.data.archived || !this.data.canWriteRecord) return
    const index = Number(e.currentTarget.dataset.index)
    const items = this.data.pendings || []
    const item = items[index] || items.find((p) => p.id === e.currentTarget.dataset.id)
    if (!item) return
    this.setData({
      showPendingSheet: true,
      pendingForm: {
        id: item.id,
        label: item.planName + ' · ' + item.categoryName,
        amount: fmt.fenToYuan(item.amountFen),
        businessDate: item.businessDate,
        hasLiability: item.hasLiability,
        principal: item.principalYuan,
        interest: item.interestYuan
      }
    })
  },
  closePendingEdit() {
    this.setData({ showPendingSheet: false })
  },
  onPendingAmount(e) {
    this.setData({ 'pendingForm.amount': e.detail.value })
  },
  onPendingDate(e) {
    this.setData({ 'pendingForm.businessDate': e.detail.value })
  },
  onPendingPrincipal(e) {
    this.setData({ 'pendingForm.principal': e.detail.value })
  },
  onPendingInterest(e) {
    this.setData({ 'pendingForm.interest': e.detail.value })
  },
  savePendingEdit() {
    const pe = this.data.pendingForm
    if (!pe.id) return
    const fen = fmt.positiveFen(pe.amount)
    if (isNaN(fen)) return wx.showToast({ title: '金额需大于 0', icon: 'none' })
    const body = { amount: fen, businessDate: pe.businessDate }
    if (pe.hasLiability) {
      const pTxt = (pe.principal || '').trim()
      const iTxt = (pe.interest || '').trim()
      if (!pTxt && !iTxt) return wx.showToast({ title: '关联负债请至少填本金或利息', icon: 'none' })
      let pFen = null
      let iFen = null
      if (pTxt !== '') {
        pFen = fmt.yuanToFen(pTxt)
        if (isNaN(pFen) || pFen < 0) return wx.showToast({ title: '本金格式不正确', icon: 'none' })
      }
      if (iTxt !== '') {
        iFen = fmt.yuanToFen(iTxt)
        if (isNaN(iFen) || iFen < 0) return wx.showToast({ title: '利息格式不正确', icon: 'none' })
      }
      if (pFen !== null && iFen !== null && pFen + iFen !== fen) {
        return wx.showToast({ title: '本金 + 利息需等于金额', icon: 'none' })
      }
      body.principalAmount = pFen
      body.interestAmount = iFen
    }
    api.patchPending(this.ledgerId, pe.id, body).then(() => {
      wx.showToast({ title: '待办已修改', icon: 'success' })
      this.setData({ showPendingSheet: false })
      this.bootstrap()
    }).catch(fmt.toastError)
  },
  skipPendingFromSheet() {
    const id = this.data.pendingForm.id
    if (!id) return
    fmt.confirmThen('跳过待办', '跳过不生成流水，立即生成下一笔待办。', () => {
      api.skipPending(this.ledgerId, id).then(() => {
        wx.showToast({ title: '已跳过', icon: 'none' })
        this.setData({ showPendingSheet: false })
        this.bootstrap()
      }).catch(fmt.toastError)
    })
  },

  showBasisInfo() {
    wx.showModal({
      title: '支出口径说明',
      content: '默认展示现金流全额（含还款本金）；退款作为支出抵减；投资亏损已含在支出中并单列。统计页可切换会计口径（还款仅计利息）。',
      showCancel: false
    })
  },
  goStatsExpense() {
    getApp().globalData.statsIntent = { direction: 'expense', period: this.data.month }
    wx.switchTab({ url: '/pages/stats/stats' })
  },
  goStatsIncome() {
    getApp().globalData.statsIntent = { direction: 'income', period: this.data.month }
    wx.switchTab({ url: '/pages/stats/stats' })
  },
  goRecords() {
    wx.switchTab({ url: '/pages/records/records' })
  },
  goDetail(e) {
    const id = e.detail && e.detail.id
    if (!id) return
    wx.navigateTo({ url: '/pages/record-detail/record-detail?logicalRecordId=' + id })
  },
  goExpense() {
    if (this.data.archived) return wx.showToast({ title: '账本已归档，只读', icon: 'none' })
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=expense' })
  },
  goEdit(e) {
    if (this.data.archived) return wx.showToast({ title: '账本已归档，只读', icon: 'none' })
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=' + e.currentTarget.dataset.type })
  },
  goAccounts() {
    wx.navigateTo({ url: '/pages/accounts/accounts?tab=account' })
  },
  goPlans() {
    wx.navigateTo({ url: '/pages/plans/plans' })
  },
  goBudgets() {
    wx.navigateTo({ url: '/pages/budgets/budgets?period=' + this.data.month })
  },
  goInvites() {
    wx.navigateTo({ url: '/pages/invites/invites' })
  },
  goCreate() {
    wx.navigateTo({ url: '/pages/ledger-create/ledger-create' })
  },
  acceptInvite(e) {
    const id = e.currentTarget.dataset.id
    api.acceptLedgerInvite(id).then(() => {
      wx.showToast({ title: '已加入账本', icon: 'success' })
      this.bootstrap()
    }).catch(fmt.toastError)
  }
})
