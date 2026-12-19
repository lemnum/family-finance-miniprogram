const api = require('../../utils/api')
const fmt = require('../../utils/format')

function mapPendingRow(p) {
  return {
    id: p.id,
    planName: p.planName,
    directionText: p.direction === 'income' ? '收入' : '支出',
    amountText: fmt.fenToYuan(p.amount),
    businessDate: p.businessDate,
    periodText: p.periodNo ? '第 ' + p.periodNo + ' 期' : '',
    categoryName: p.categoryName || '待选类别',
    status: p.status
  }
}

Page({
  data: {
    loading: true,
    hasLedger: false,
    archived: false,
    ledgerName: '',
    meName: '',
    isOwner: false,
    isAdmin: false,
    canWriteRecord: false,
    canPlan: false,
    canBudget: false,
    canAsset: false,
    canLiability: false,
    canAccount: false,
    canCategory: false,
    month: '',
    incomeText: '0.00',
    expenseText: '0.00',
    netText: '0.00',
    activeTotalText: '0.00',
    netWorthText: '0.00',
    liabilityTotalText: '0.00',
    pendingCount: 0,
    pendings: [],
    dueSoon: [],
    budgetAlerts: [],
    recentRecords: [],
    invites: [],
    error: ''
  },
  onShow() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const me = app.globalData.me || {}
    this.setData({ meName: me.nickname || me.username || '', isAdmin: !!me.isAdmin })
    this.bootstrap()
  },
  bootstrap() {
    const app = getApp()
    api.me().then((me) => {
      app.setLogin(app.globalData.token, me)
      this.setData({ meName: me.nickname || me.username || '', isAdmin: !!me.isAdmin })
    }).catch(() => {})
    api.ledgerInvites().then((invites) => this.setData({ invites: invites || [] })).catch(() => {})
    api.ledgers().then((list) => {
      if (!list || list.length === 0) {
        app.setLedger(null)
        this.ledgerId = ''
        this.setData({ hasLedger: false, loading: false })
        return
      }
      const ledger = list.find((l) => l.id === app.globalData.ledgerId) || list[0]
      app.setLedger(ledger)
      this.ledgerId = ledger.id
      const perms = ledger.permissions || []
      this.setData({
        hasLedger: true,
        loading: false,
        ledgerName: ledger.name + (ledger.status === 'archived' ? '（已归档）' : ''),
        archived: ledger.status === 'archived',
        isOwner: !!ledger.isOwner,
        canWriteRecord: perms.indexOf('record.write') >= 0,
        canPlan: perms.indexOf('plan.write') >= 0,
        canBudget: perms.indexOf('budget.write') >= 0,
        canAsset: perms.indexOf('asset.write') >= 0,
        canLiability: perms.indexOf('liability.write') >= 0,
        canAccount: perms.indexOf('account.write') >= 0,
        canCategory: perms.indexOf('category.write') >= 0,
        error: ''
      })
      this.loadHome(ledger.id)
    }).catch((err) => {
      this.setData({ loading: false, error: err.message || '加载失败' })
      if (err.code === 2001 || err.code === 2002 || err.code === 2003) {
        wx.reLaunch({ url: '/pages/login/login' })
      }
    })
  },
  loadHome(ledgerId) {
    api.home(ledgerId, fmt.currentMonth()).then((home) => {
      const pendings = (home.pendings || []).map(mapPendingRow)
      const dueSoon = (home.dueSoon || []).map(mapPendingRow)
      const budgetAlerts = (home.budgetAlerts || []).map((a) => ({
        categoryName: a.categoryName || '总预算',
        budgetText: fmt.fenToYuan(a.budgetAmount),
        actualText: fmt.fenToYuan(a.actualAmount),
        exceeded: !!a.exceeded
      }))
      const recentRecords = (home.recentRecords || []).map((r) => {
        const row = fmt.recordRow(r)
        return {
          id: r.id,
          logicalRecordId: r.logicalRecordId,
          title: row.typeLabel + ' · ' + row.categoryText,
          sub: row.businessDate + (row.accountText ? ' · ' + row.accountText : ''),
          amountText: row.amountText,
          income: r.businessType === 'income'
        }
      })
      this.setData({
        month: home.month,
        incomeText: fmt.fenToYuan(home.income),
        expenseText: fmt.fenToYuan(home.expense),
        netText: fmt.fenToYuan(home.net),
        activeTotalText: fmt.fenToYuan(home.property.activeTotal),
        netWorthText: fmt.fenToYuan(home.property.netWorth),
        liabilityTotalText: fmt.fenToYuan(home.property.liabilityTotal),
        pendingCount: home.pendingCount,
        pendings,
        dueSoon,
        budgetAlerts,
        recentRecords
      })
    }).catch(fmt.toastError)
  },
  confirmPending(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('确认入账', '确认后生成正式流水，并自动生成下一笔待办。', () => {
      api.confirmPending(getApp().globalData.ledgerId, id, {}).then(() => {
        wx.showToast({ title: '已入账', icon: 'success' })
        this.bootstrap()
      }).catch(fmt.toastError)
    })
  },
  skipPending(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('跳过待办', '跳过不生成流水，立即生成下一笔待办。', () => {
      api.skipPending(getApp().globalData.ledgerId, id).then(() => {
        wx.showToast({ title: '已跳过', icon: 'none' })
        this.bootstrap()
      }).catch(fmt.toastError)
    })
  },
  goEdit(e) {
    if (this.data.archived) return wx.showToast({ title: '账本已归档，只读', icon: 'none' })
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=' + e.currentTarget.dataset.type })
  },
  goRecords() {
    wx.navigateTo({ url: '/pages/records/records' })
  },
  goDetail(e) {
    wx.navigateTo({ url: '/pages/record-detail/record-detail?logicalRecordId=' + e.currentTarget.dataset.id })
  },
  goStats() { wx.navigateTo({ url: '/pages/stats/stats' }) },
  goAccounts() { wx.navigateTo({ url: '/pages/accounts/accounts' }) },
  goAssets() { wx.navigateTo({ url: '/pages/assets/assets' }) },
  goLiabilities() { wx.navigateTo({ url: '/pages/liabilities/liabilities' }) },
  goPlans() { wx.navigateTo({ url: '/pages/plans/plans' }) },
  goBudgets() { wx.navigateTo({ url: '/pages/budgets/budgets' }) },
  goCategories() { wx.navigateTo({ url: '/pages/categories/categories' }) },
  goAudit() { wx.navigateTo({ url: '/pages/audit/audit' }) },
  goMembers() { wx.navigateTo({ url: '/pages/members/members' }) },
  goMe() { wx.navigateTo({ url: '/pages/me/me' }) },
  goAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }) },
  goCreate() {
    wx.navigateTo({ url: '/pages/ledger-create/ledger-create' })
  },
  acceptInvite(e) {
    const id = e.currentTarget.dataset.id
    api.acceptLedgerInvite(id).then(() => {
      wx.showToast({ title: '已加入账本', icon: 'success' })
      this.bootstrap()
    }).catch(fmt.toastError)
  },
  logout() {
    getApp().clearLogin()
    wx.reLaunch({ url: '/pages/login/login' })
  }
})
