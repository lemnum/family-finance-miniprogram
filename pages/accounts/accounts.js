const api = require('../../utils/api')
const fmt = require('../../utils/format')

const TYPES = ['bank', 'credit_card', 'cash', 'third_party', 'other']
const ASSET_TYPES = ['wealth', 'stock', 'bond', 'property', 'other']
const LIAB_TYPES = ['mortgage', 'car_loan', 'credit_loan', 'other']
const LIAB_MODES = ['opening', 'borrow']
const LIAB_MODE_LABELS = ['存量贷款（登记期初负债）', '新借入（放款入账户）']

/**
 * 资产账户页：账户 / 资产 / 负债 三个标签共用一页，
 * V2：顶部净资产总览卡 + 分组小计 + 行点击底部 sheet 操作。
 */
function daysUntil(dateStr) {
  if (!dateStr) return null
  const p = String(dateStr).split('-')
  if (p.length !== 3) return null
  const target = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target.getTime() - today.getTime()) / 86400000)
}

Page({
  data: {
    tab: 'account',
    ledgerId: '',
    archived: false,
    canAccount: false,
    canAsset: false,
    canLiability: false,
    today: fmt.today(),

    // 总览
    netWorthText: '0.00',
    netWorthNeg: false,
    accountTotalText: '0.00',
    assetTotalText: '0.00',
    liabTotalText: '0.00',

    // 行操作 sheet
    showAccountSheet: false,
    sheetAccount: null,
    showAssetSheet: false,
    sheetAsset: null,
    showLiabSheet: false,
    sheetLiab: null,
    showOpeningSheet: false,

    // ---------- 账户 ----------
    accounts: [],
    accountGroups: [],
    hiddenAccounts: [],
    accountSummaryText: '',
    showCreate: false,
    typeLabels: TYPES.map((t) => fmt.ACCOUNT_TYPE_LABEL[t]),
    typeIndex: 0,
    form: { name: '', tailNo: '', creditLimit: '', openingAmount: '', openingDate: '', remark: '' },
    opening: { accountId: '', accountName: '', amount: '', businessDate: '' },
    editing: { accountId: '', type: '', isCredit: false, systemKey: '', name: '', tailNo: '', creditLimit: '', remark: '' },
    busy: false,
    error: '',

    // ---------- 资产 ----------
    assets: [],
    assetSummaryText: '',
    activeAccounts: [],
    accountLabels: [],
    accountIds: [],
    diffCategoryLabels: ['不指定（差额归未分类）'],
    diffCategoryIds: [''],
    assetShowCreate: false,
    assetTypeLabels: ASSET_TYPES.map((t) => fmt.ASSET_TYPE_LABEL[t]),
    assetTypeIndex: 0,
    assetForm: {
      name: '', code: '', costAmount: '', totalUnits: '', unitLabel: '份',
      startDate: '', endDate: '', expectedReturn: '', remark: ''
    },
    assetCreateAccountIndex: 0,
    assetExcludeFromNetWorth: false,
    assetExtract: {
      assetId: '', assetName: '', remainingUnits: 0, remainingCostText: '',
      units: '', receivedAmount: '', businessDate: '', remark: '', accountIndex: 0, diffIndex: 0
    },
    assetEdit: { assetId: '', name: '', code: '', startDate: '', endDate: '', expectedReturn: '', remark: '' },
    assetBusy: false,
    assetError: '',

    // ---------- 负债 ----------
    liabRows: [],
    liabSummaryText: '',
    liabShowCreate: false,
    liabTypeLabels: LIAB_TYPES.map((t) => fmt.LIABILITY_TYPE_LABEL[t]),
    liabTypeIndex: 0,
    liabModeLabels: LIAB_MODE_LABELS,
    liabModeIndex: 0,
    liabAccountIndex: 0,
    liabOwnerLabels: ['不指定归属人'],
    liabOwnerIds: [''],
    liabForm: { name: '', principal: '', startDate: '', endDate: '', remark: '' },
    liabEdit: { liabilityId: '', name: '', typeIndex: 0, accountIndex: 0, ownerIndex: 0, startDate: '', endDate: '', remark: '' },
    liabBusy: false,
    liabError: ''
  },

  onLoad(options) {
    const raw = (options && options.tab) || 'account'
    const tab = ['account', 'asset', 'liability'].indexOf(raw) >= 0 ? raw : 'account'
    this.setData({ tab })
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
      today: fmt.today(),
      opening: Object.assign({}, this.data.opening, { businessDate: fmt.today() })
    })
    this.loadLedger()
    this.loadTab()
  },

  onTabTap(e) {
    const tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.tab) return
    if (['account', 'asset', 'liability'].indexOf(tab) < 0) return
    this.setData({ tab })
    this.loadTab()
  },

  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      const perms = l.permissions || []
      this.setData({
        canAccount: perms.indexOf('account.write') >= 0,
        canAsset: perms.indexOf('asset.write') >= 0,
        canLiability: perms.indexOf('liability.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },

  loadTab() {
    const tab = this.data.tab
    if (tab === 'account') {
      this.loadAccounts()
      return
    }
    if (tab === 'asset') {
      this.loadOptions(true, false).then(() => this.loadAssets()).catch(fmt.toastError)
      return
    }
    if (tab === 'liability') {
      this.loadOptions(false, true).then(() => this.loadLiabilities()).catch(fmt.toastError)
    }
  },

  loadOverview() {
    const id = this.data.ledgerId
    if (!id) return
    Promise.all([
      api.accounts(id).catch(() => []),
      api.assets(id, {}).catch(() => []),
      api.liabilities(id).catch(() => [])
    ]).then(([accs, asts, liabs]) => {
      const accTotal = (accs || []).filter((a) => a.status === 'active' && !a.hidden).reduce((s, a) => s + Number(a.balance || 0), 0)
      const astTotal = (asts || [])
        .filter((a) => a.status === 'holding' || a.status === 'matured')
        .reduce((s, a) => s + Number(a.remainingCost || 0), 0)
      const liabTotal = (liabs || []).filter((l) => l.status === 'active').reduce((s, l) => s + Number(l.remainingPrincipal || 0), 0)
      const net = accTotal + astTotal - liabTotal
      this.setData({
        netWorthText: fmt.money(net),
        netWorthNeg: net < 0,
        accountTotalText: fmt.money(accTotal),
        assetTotalText: fmt.money(astTotal),
        liabTotalText: fmt.money(liabTotal)
      })
    }).catch(() => {})
  },

  loadOptions(needCategories, needMembers) {
    const ledgerId = this.data.ledgerId
    const tasks = [api.accounts(ledgerId)]
    tasks.push(needCategories ? api.categories(ledgerId) : Promise.resolve(null))
    tasks.push(needMembers ? api.members(ledgerId, 'active') : Promise.resolve(null))
    return Promise.all(tasks).then(([accounts, cats, members]) => {
      const active = (accounts || []).filter((a) => a.status === 'active' && !a.hidden)
      const patch = {
        activeAccounts: active,
        accountLabels: active.map((a) => a.name + (a.tailNo ? '（' + a.tailNo + '）' : '') + ' · 余额 ' + fmt.fenToYuan(a.balance)),
        accountIds: active.map((a) => a.id)
      }
      if (needCategories) {
        const catsObj = cats || { income: [], expense: [] }
        const leaves = fmt.flattenLeaves(catsObj.income || [], '', [])
          .concat(fmt.flattenLeaves(catsObj.expense || [], '', []))
        patch.diffCategoryLabels = ['不指定（差额归未分类）']
          .concat(leaves.map((c) => (c.direction === 'income' ? '[收] ' : '[支] ') + c.label))
        patch.diffCategoryIds = [''].concat(leaves.map((c) => c.id))
        patch.assetExtract = Object.assign({}, this.data.assetExtract, { businessDate: fmt.today() })
      }
      if (needMembers) {
        const list = members || []
        patch.liabOwnerLabels = ['不指定归属人'].concat(list.map((m) => m.nickname || m.username))
        patch.liabOwnerIds = [''].concat(list.map((m) => m.userId))
      }
      this.setData(patch)
    })
  },

  // ================================================================== 账户

  loadAccounts() {
    api.accounts(this.data.ledgerId).then((list) => {
      const rows = (list || []).map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        typeText: fmt.ACCOUNT_TYPE_LABEL[a.type] || a.type,
        tailNo: a.tailNo || '',
        balance: Number(a.balance || 0),
        balanceText: fmt.money(a.balance),
        balanceAbsText: fmt.money(Math.abs(Number(a.balance || 0))),
        negative: Number(a.balance) < 0,
        status: a.status,
        statusText: a.status === 'active' ? '启用' : (a.status === 'disabled' ? '已禁用' : '已删除'),
        hidden: !!a.hidden,
        systemKey: a.systemKey || '',
        creditLimitText: a.creditLimit === null || a.creditLimit === undefined ? '' : fmt.money(a.creditLimit),
        hasOpening: a.hasOpening,
        remark: a.remark || ''
      })).filter((r) => r.status !== 'deleted')
      const visibleRows = rows.filter((r) => !r.hidden)
      const hiddenAccounts = rows.filter((r) => r.hidden)
      const map = {}
      visibleRows.forEach((r) => {
        if (!map[r.typeText]) map[r.typeText] = []
        map[r.typeText].push(r)
      })
      const accountGroups = Object.keys(map).map((k) => ({
        typeText: k,
        totalText: fmt.money(map[k].reduce((s, r) => s + r.balance, 0)),
        items: map[k]
      }))
      const activeRows = visibleRows.filter((r) => r.status === 'active')
      let summary = activeRows.length > 0
        ? activeRows.length + ' 个启用账户 · 合计 ¥' + fmt.money(activeRows.reduce((s, r) => s + r.balance, 0))
        : '暂无启用账户'
      if (hiddenAccounts.length > 0) summary += ' · 已隐藏 ' + hiddenAccounts.length + ' 个（不计入资产）'
      this.setData({
        accounts: rows,
        accountGroups,
        hiddenAccounts,
        accountSummaryText: summary,
        error: ''
      })
      this.loadOverview()
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },

  toggleCreate() {
    this.setData({ showCreate: !this.data.showCreate, error: '' })
  },

  closeCreate() {
    this.setData({ showCreate: false, error: '' })
  },

  openAccountSheet(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.accounts || []).find((a) => a.id === id)
    if (!item) return
    this.setData({ showAccountSheet: true, sheetAccount: item, error: '' })
  },

  closeAccountSheet() {
    this.setData({ showAccountSheet: false })
  },

  sheetAccountRecords() {
    const a = this.data.sheetAccount
    if (!a) return
    this.setData({ showAccountSheet: false })
    wx.navigateTo({ url: '/pages/records/records?accountId=' + a.id })
  },

  sheetAccountOpening() {
    const a = this.data.sheetAccount
    if (!a) return
    this.beginOpening(a.id, a.name)
  },

  sheetAccountEdit() {
    const a = this.data.sheetAccount
    if (!a) return
    this.setData({ showAccountSheet: false })
    this.startEdit({ currentTarget: { dataset: { id: a.id } } })
  },

  sheetAccountToggleStatus() {
    const a = this.data.sheetAccount
    if (!a) return
    this.setData({ showAccountSheet: false })
    this.toggleStatus({ currentTarget: { dataset: { id: a.id, status: a.status } } })
  },

  sheetAccountToggleHidden() {
    const a = this.data.sheetAccount
    if (!a) return
    this.setData({ showAccountSheet: false })
    const next = !a.hidden
    const run = () => {
      api.patchAccount(this.data.ledgerId, a.id, { hidden: next }).then(() => {
        wx.showToast({ title: next ? '已隐藏' : '已取消隐藏', icon: 'none' })
        this.loadAccounts()
      }).catch(fmt.toastError)
    }
    if (next && Number(a.balance || 0) !== 0) {
      fmt.confirmThen(
        '隐藏账户',
        '隐藏后该账户不计入总资产，也不出现在记一笔的候选账户中；其余额 ¥' + fmt.money(a.balance) + ' 将不再计入资产。确认隐藏「' + a.name + '」？',
        run
      )
      return
    }
    run()
  },

  sheetAccountRemove() {
    const a = this.data.sheetAccount
    if (!a) return
    this.setData({ showAccountSheet: false })
    this.removeAccount({ currentTarget: { dataset: { id: a.id, name: a.name } } })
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
      this.loadAccounts()
    }).catch((err) => {
      this.setData({ busy: false, error: err.message || '创建失败' })
    })
  },

  startOpening(e) {
    this.beginOpening(e.currentTarget.dataset.id, e.currentTarget.dataset.name)
  },

  beginOpening(id, name) {
    this.setData({
      showAccountSheet: false,
      showOpeningSheet: true,
      opening: { accountId: id, accountName: name, amount: '', businessDate: fmt.today() },
      error: ''
    })
  },

  cancelOpening() {
    this.setData({
      showOpeningSheet: false,
      opening: { accountId: '', accountName: '', amount: '', businessDate: fmt.today() }
    })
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
      this.loadAccounts()
    }).catch((err) => this.setData({ error: err.message || '录入失败' }))
  },

  toggleStatus(e) {
    const id = e.currentTarget.dataset.id
    const status = e.currentTarget.dataset.status
    const next = status === 'active' ? 'disabled' : 'active'
    api.patchAccount(this.data.ledgerId, id, { status: next }).then(() => {
      wx.showToast({ title: next === 'disabled' ? '已禁用' : '已恢复', icon: 'none' })
      this.loadAccounts()
    }).catch(fmt.toastError)
  },

  removeAccount(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('删除账户', '删除前要求账户余额为 0；信用卡有欠款需先还清或只做禁用。确认删除「' + name + '」？', () => {
      api.deleteAccount(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已删除', icon: 'success' })
        this.loadAccounts()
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
          systemKey: a.systemKey || '',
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
    this.setData({ editing: { accountId: '', type: '', isCredit: false, systemKey: '', name: '', tailNo: '', creditLimit: '', remark: '' } })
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
      this.loadAccounts()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },

  goAdjust() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=adjustment' })
  },

  goOpening() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=opening' })
  },

  // ================================================================== 资产

  loadAssets() {
    api.assets(this.data.ledgerId, {}).then((list) => {
      const rows = (list || []).map((a) => {
        let maturityWarn = ''
        let maturityClass = ''
        if (a.status === 'holding' && a.endDate) {
          const diff = daysUntil(a.endDate)
          if (diff !== null) {
            if (diff < 0) {
              maturityWarn = '已到期'
              maturityClass = 'danger'
            } else if (diff <= 7) {
              maturityWarn = diff === 0 ? '今天到期' : diff + ' 天后到期'
              maturityClass = 'warn'
            }
          }
        }
        const remainingUnits = Number(a.remainingUnits || 0)
        const totalUnits = Number(a.totalUnits || 0)
        const remainPercent = totalUnits > 0 ? Math.round((remainingUnits / totalUnits) * 100) : 0
        const rawStatus = a.status
        const isActiveStatus = rawStatus === 'holding' || rawStatus === 'matured'
        return {
          id: a.id,
          name: a.name,
          assetType: a.assetType,
          accountId: a.accountId,
          typeText: fmt.ASSET_TYPE_LABEL[a.assetType] || a.assetType,
          code: a.code || '',
          cost: Number(a.costAmount || 0),
          costText: fmt.money(a.costAmount),
          remainingCost: Number(a.remainingCost || 0),
          remainingCostText: fmt.money(a.remainingCost),
          totalUnits,
          remainingUnits,
          remainPercent,
          isActiveStatus,
          unitLabel: a.unitLabel || '份',
          status: a.status,
          statusText: fmt.ASSET_STATUS_LABEL[a.status] || a.status,
          excludeFromNetWorth: !!a.excludeFromNetWorth,
          accountName: (this.data.activeAccounts.find((x) => x.id === a.accountId) || {}).name || '',
          startDate: a.startDate || '',
          endDate: a.endDate || '',
          maturityWarn,
          maturityClass,
          expectedReturnText: a.expectedReturn === null || a.expectedReturn === undefined ? '' : fmt.fenToYuan(a.expectedReturn),
          remark: a.remark || ''
        }
      })
      const active = rows.filter((r) => r.isActiveStatus)
      const totalRemaining = active.reduce((s, r) => s + r.remainingCost, 0)
      this.setData({
        assets: rows,
        assetSummaryText: active.length > 0
          ? active.length + ' 项持仓 · 剩余成本 ¥' + fmt.money(totalRemaining)
          : '暂无持仓资产',
        assetError: ''
      })
      this.loadOverview()
    }).catch((err) => this.setData({ assetError: err.message || '加载失败' }))
  },

  cancelAssetCreate() {
    this.setData({ assetShowCreate: false, assetError: '' })
  },

  openAssetSheet(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.assets || []).find((a) => a.id === id)
    if (!item) return
    this.setData({ showAssetSheet: true, sheetAsset: item, assetError: '' })
  },

  closeAssetSheet() {
    this.setData({ showAssetSheet: false })
  },

  sheetAssetExtract() {
    const a = this.data.sheetAsset
    if (!a) return
    this.setData({ showAssetSheet: false })
    this.startAssetExtract({ currentTarget: { dataset: { id: a.id, accountId: a.accountId } } })
  },

  sheetAssetEdit() {
    const a = this.data.sheetAsset
    if (!a) return
    this.setData({ showAssetSheet: false })
    this.startAssetEdit({ currentTarget: { dataset: { id: a.id } } })
  },

  sheetAssetExclude() {
    const a = this.data.sheetAsset
    if (!a) return
    this.setData({ showAssetSheet: false })
    this.toggleAssetExclude({ currentTarget: { dataset: { id: a.id, value: a.excludeFromNetWorth } } })
  },

  sheetAssetStatus(e) {
    const a = this.data.sheetAsset
    if (!a) return
    const status = e.currentTarget.dataset.status
    this.setData({ showAssetSheet: false })
    this.changeAssetStatus({ currentTarget: { dataset: { id: a.id, status } } })
  },

  assetToggleCreate() {
    this.setData({ assetShowCreate: !this.data.assetShowCreate, assetError: '' })
  },

  onAssetFormInput(e) {
    this.setData({ ['assetForm.' + e.currentTarget.dataset.key]: e.detail.value, assetError: '' })
  },

  onAssetTypeChange(e) {
    this.setData({ assetTypeIndex: Number(e.detail.value) })
  },

  onAssetStartDate(e) { this.setData({ 'assetForm.startDate': e.detail.value }) },
  onAssetEndDate(e) { this.setData({ 'assetForm.endDate': e.detail.value }) },
  onAssetCreateAccountChange(e) { this.setData({ assetCreateAccountIndex: Number(e.detail.value) }) },
  onAssetExcludeChange(e) { this.setData({ assetExcludeFromNetWorth: e.detail.value }) },

  submitAssetCreate() {
    if (this.data.assetBusy) return
    const f = this.data.assetForm
    const name = (f.name || '').trim()
    if (!name) return this.setData({ assetError: '请输入资产名称' })
    const cost = fmt.positiveFen(f.costAmount)
    if (isNaN(cost)) return this.setData({ assetError: '买入成本需大于 0' })
    const units = parseInt(f.totalUnits, 10)
    if (!(units > 0)) return this.setData({ assetError: '总份数需为正整数' })
    const accountId = this.data.accountIds[this.data.assetCreateAccountIndex]
    if (!accountId) return this.setData({ assetError: '请先创建有效支付账户' })
    const body = {
      name,
      assetType: ASSET_TYPES[this.data.assetTypeIndex],
      costAmount: cost,
      totalUnits: units,
      unitLabel: (f.unitLabel || '份').trim(),
      accountId,
      businessDate: fmt.today(),
      excludeFromNetWorth: !!this.data.assetExcludeFromNetWorth
    }
    if ((f.code || '').trim()) body.code = f.code.trim()
    if (f.startDate) body.startDate = f.startDate
    if (f.endDate) body.endDate = f.endDate
    if (f.expectedReturn !== '') {
      const er = fmt.yuanToFen(f.expectedReturn)
      if (isNaN(er)) return this.setData({ assetError: '预期收益格式不正确' })
      body.expectedReturn = er
    }
    if ((f.remark || '').trim()) body.remark = f.remark.trim()
    this.setData({ assetBusy: true, assetError: '' })
    api.createAsset(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '买入已入账', icon: 'success' })
      this.setData({
        assetBusy: false,
        assetShowCreate: false,
        assetTypeIndex: 0,
        assetExcludeFromNetWorth: false,
        assetCreateAccountIndex: 0,
        assetForm: {
          name: '', code: '', costAmount: '', totalUnits: '', unitLabel: '份',
          startDate: '', endDate: '', expectedReturn: '', remark: ''
        }
      })
      this.loadAssets()
    }).catch((err) => this.setData({ assetBusy: false, assetError: err.message || '保存失败' }))
  },

  startAssetExtract(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.assets.find((a) => a.id === id)
    if (!item) return
    let accountIndex = this.data.activeAccounts.findIndex((a) => a.id === e.currentTarget.dataset.accountId)
    if (accountIndex < 0) accountIndex = 0
    this.setData({
      assetExtract: {
        assetId: id,
        assetName: item.name,
        remainingUnits: item.remainingUnits,
        remainingCostText: item.remainingCostText,
        units: '',
        receivedAmount: '',
        businessDate: fmt.today(),
        remark: '',
        accountIndex,
        diffIndex: 0
      },
      assetError: ''
    })
  },

  cancelAssetExtract() {
    this.setData({ assetExtract: Object.assign({}, this.data.assetExtract, { assetId: '' }) })
  },

  onAssetExtractInput(e) {
    this.setData({ ['assetExtract.' + e.currentTarget.dataset.key]: e.detail.value, assetError: '' })
  },

  onAssetExtractAccount(e) { this.setData({ 'assetExtract.accountIndex': Number(e.detail.value) }) },
  onAssetExtractDiff(e) { this.setData({ 'assetExtract.diffIndex': Number(e.detail.value) }) },
  onAssetExtractDate(e) { this.setData({ 'assetExtract.businessDate': e.detail.value }) },

  submitAssetExtract() {
    const ex = this.data.assetExtract
    if (!ex.assetId) return
    const units = parseInt(ex.units, 10)
    if (!(units > 0) || units > ex.remainingUnits) {
      return this.setData({ assetError: '提取份数需为 1–' + ex.remainingUnits + ' 的整数' })
    }
    const received = fmt.yuanToFen(ex.receivedAmount)
    if (isNaN(received) || received < 0) {
      return this.setData({ assetError: '到账金额格式不正确' })
    }
    const body = {
      units,
      receivedAmount: received,
      businessDate: ex.businessDate
    }
    const accId = this.data.accountIds[ex.accountIndex]
    if (accId) body.accountId = accId
    const diffId = this.data.diffCategoryIds[ex.diffIndex]
    if (diffId) body.diffCategoryId = diffId
    if ((ex.remark || '').trim()) body.remark = ex.remark.trim()
    this.setData({ assetBusy: true, assetError: '' })
    api.extractAsset(this.data.ledgerId, ex.assetId, body).then((res) => {
      let msg = '已提取'
      if (res.diffRecord) {
        msg = res.diffRecord.specialFlag === 'investment_loss' ? '已提取（差额记投资亏损）' : '已提取（差额记投资收益）'
      }
      wx.showToast({ title: msg, icon: 'none' })
      this.setData({
        assetBusy: false,
        assetExtract: Object.assign({}, this.data.assetExtract, { assetId: '' })
      })
      this.loadAssets()
    }).catch((err) => this.setData({ assetBusy: false, assetError: err.message || '提取失败' }))
  },

  startAssetEdit(e) {
    const id = e.currentTarget.dataset.id
    api.asset(this.data.ledgerId, id).then((a) => {
      this.setData({
        assetEdit: {
          assetId: a.id,
          name: a.name || '',
          code: a.code || '',
          startDate: a.startDate || '',
          endDate: a.endDate || '',
          expectedReturn: a.expectedReturn === null || a.expectedReturn === undefined ? '' : fmt.fenToYuan(a.expectedReturn),
          remark: a.remark || ''
        },
        assetError: ''
      })
    }).catch(fmt.toastError)
  },

  cancelAssetEdit() {
    this.setData({ assetEdit: { assetId: '', name: '', code: '', startDate: '', endDate: '', expectedReturn: '', remark: '' } })
  },

  onAssetEditInput(e) {
    this.setData({ ['assetEdit.' + e.currentTarget.dataset.key]: e.detail.value, assetError: '' })
  },

  saveAssetEdit() {
    if (this.data.assetBusy) return
    const ed = this.data.assetEdit
    if (!ed.assetId) return
    const name = (ed.name || '').trim()
    if (!name) return this.setData({ assetError: '请输入资产名称' })
    const dateRe = /^\d{4}-\d{2}-\d{2}$/
    const startDate = (ed.startDate || '').trim()
    const endDate = (ed.endDate || '').trim()
    if (startDate && !dateRe.test(startDate)) return this.setData({ assetError: '开始日格式应为 YYYY-MM-DD，或留空' })
    if (endDate && !dateRe.test(endDate)) return this.setData({ assetError: '结束日格式应为 YYYY-MM-DD，或留空' })
    if (startDate && endDate && endDate < startDate) return this.setData({ assetError: '结束日不能早于开始日' })
    const body = {
      name,
      code: (ed.code || '').trim() || null,
      startDate: startDate || null,
      endDate: endDate || null,
      remark: (ed.remark || '').trim() || null
    }
    const erTxt = (ed.expectedReturn || '').trim()
    if (erTxt === '') {
      body.expectedReturn = null
    } else {
      const er = fmt.yuanToFen(erTxt)
      if (isNaN(er)) return this.setData({ assetError: '预期收益格式不正确' })
      body.expectedReturn = er
    }
    this.setData({ assetBusy: true, assetError: '' })
    api.patchAsset(this.data.ledgerId, ed.assetId, body).then(() => {
      wx.showToast({ title: '资产已更新', icon: 'success' })
      this.setData({ assetBusy: false })
      this.cancelAssetEdit()
      this.loadAssets()
    }).catch((err) => this.setData({ assetBusy: false, assetError: err.message || '保存失败' }))
  },

  toggleAssetExclude(e) {
    const id = e.currentTarget.dataset.id
    const cur = !!e.currentTarget.dataset.value
    api.patchAsset(this.data.ledgerId, id, { excludeFromNetWorth: !cur }).then(() => {
      wx.showToast({ title: !cur ? '已排除首页总资产' : '已计入首页总资产', icon: 'none' })
      this.loadAssets()
    }).catch(fmt.toastError)
  },

  changeAssetStatus(e) {
    const id = e.currentTarget.dataset.id
    const status = e.currentTarget.dataset.status
    fmt.confirmThen('变更资产状态', '确认将状态改为「' + (fmt.ASSET_STATUS_LABEL[status] || status) + '」？置为 sold 需要剩余份数为 0，且不可回到持有中。', () => {
      api.patchAsset(this.data.ledgerId, id, { status }).then(() => {
        wx.showToast({ title: '已更新', icon: 'success' })
        this.loadAssets()
      }).catch(fmt.toastError)
    })
  },

  // ================================================================== 负债

  loadLiabilities() {
    api.liabilities(this.data.ledgerId).then((list) => {
      const rows = (list || []).map((l) => {
        const initial = Number(l.initialPrincipal || 0)
        const remaining = Number(l.remainingPrincipal || 0)
        const repaidPercent = initial > 0 ? Math.max(0, Math.min(100, Math.round(((initial - remaining) / initial) * 100))) : 0
        let dueWarn = ''
        let dueClass = ''
        if (l.status === 'active' && l.endDate) {
          const diff = daysUntil(l.endDate)
          if (diff !== null) {
            if (diff < 0) { dueWarn = '已到期'; dueClass = 'danger' }
            else if (diff <= 7) { dueWarn = diff === 0 ? '今天到期' : diff + ' 天后到期'; dueClass = 'warn' }
          }
        }
        return {
          id: l.id,
          name: l.name,
          liabilityType: l.liabilityType,
          typeText: fmt.LIABILITY_TYPE_LABEL[l.liabilityType] || l.liabilityType,
          initial,
          remaining,
          initialText: fmt.money(l.initialPrincipal),
          remainingText: fmt.money(l.remainingPrincipal),
          repaidPercent,
          status: l.status,
          statusText: l.status === 'settled' ? '已结清' : '进行中',
          startDate: l.startDate || '',
          endDate: l.endDate || '',
          dueWarn,
          dueClass,
          remark: l.remark || ''
        }
      })
      const active = rows.filter((r) => r.status === 'active')
      const totalRemaining = active.reduce((s, r) => s + r.remaining, 0)
      this.setData({
        liabRows: rows,
        liabSummaryText: active.length > 0
          ? active.length + ' 笔进行中 · 剩余本金 ¥' + fmt.money(totalRemaining)
          : '暂无进行中的负债',
        liabError: ''
      })
      this.loadOverview()
    }).catch((err) => this.setData({ liabError: err.message || '加载失败' }))
  },

  cancelLiabCreate() {
    this.setData({ liabShowCreate: false, liabError: '' })
  },

  openLiabSheet(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.liabRows || []).find((l) => l.id === id)
    if (!item) return
    this.setData({ showLiabSheet: true, sheetLiab: item, liabError: '' })
  },

  closeLiabSheet() {
    this.setData({ showLiabSheet: false })
  },

  sheetLiabRepay() {
    const l = this.data.sheetLiab
    if (!l) return
    this.setData({ showLiabSheet: false })
    this.goLiabRepay({ currentTarget: { dataset: { id: l.id } } })
  },

  sheetLiabBorrow() {
    const l = this.data.sheetLiab
    if (!l) return
    this.setData({ showLiabSheet: false })
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=transfer&liabilityId=' + l.id })
  },

  sheetLiabEdit() {
    const l = this.data.sheetLiab
    if (!l) return
    this.setData({ showLiabSheet: false })
    this.startLiabEdit({ currentTarget: { dataset: { id: l.id } } })
  },

  liabToggleCreate() {
    this.setData({ liabShowCreate: !this.data.liabShowCreate, liabError: '' })
  },

  onLiabFormInput(e) {
    this.setData({ ['liabForm.' + e.currentTarget.dataset.key]: e.detail.value, liabError: '' })
  },

  onLiabTypeChange(e) { this.setData({ liabTypeIndex: Number(e.detail.value) }) },
  onLiabModeChange(e) { this.setData({ liabModeIndex: Number(e.detail.value) }) },
  onLiabAccountChange(e) { this.setData({ liabAccountIndex: Number(e.detail.value) }) },
  onLiabStartDate(e) { this.setData({ 'liabForm.startDate': e.detail.value }) },
  onLiabEndDate(e) { this.setData({ 'liabForm.endDate': e.detail.value }) },

  submitLiabCreate() {
    if (this.data.liabBusy) return
    const f = this.data.liabForm
    const name = (f.name || '').trim()
    if (!name) return this.setData({ liabError: '请输入负债名称' })
    const principal = fmt.positiveFen(f.principal)
    if (isNaN(principal)) return this.setData({ liabError: '本金需大于 0' })
    const mode = LIAB_MODES[this.data.liabModeIndex]
    const accountId = this.data.accountIds[this.data.liabAccountIndex]
    if (mode === 'borrow' && !accountId) return this.setData({ liabError: '新借入必须选择放款入账账户' })
    const body = {
      name,
      liabilityType: LIAB_TYPES[this.data.liabTypeIndex],
      principal,
      mode,
      businessDate: fmt.today()
    }
    if (accountId) body.accountId = accountId
    if (f.startDate) body.startDate = f.startDate
    if (f.endDate) body.endDate = f.endDate
    if ((f.remark || '').trim()) body.remark = f.remark.trim()
    this.setData({ liabBusy: true, liabError: '' })
    api.createLiability(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '负债已登记', icon: 'success' })
      this.setData({
        liabBusy: false,
        liabShowCreate: false,
        liabTypeIndex: 0,
        liabModeIndex: 0,
        liabAccountIndex: 0,
        liabForm: { name: '', principal: '', startDate: '', endDate: '', remark: '' }
      })
      this.loadLiabilities()
    }).catch((err) => this.setData({ liabBusy: false, liabError: err.message || '保存失败' }))
  },

  startLiabEdit(e) {
    const id = e.currentTarget.dataset.id
    api.liability(this.data.ledgerId, id).then((l) => {
      const ti = LIAB_TYPES.indexOf(l.liabilityType)
      let ai = this.data.accountIds.indexOf(l.accountId || '')
      if (ai < 0) ai = 0
      let oi = this.data.liabOwnerIds.indexOf(l.ownerUserId || '')
      if (oi < 0) oi = 0
      this.setData({
        liabEdit: {
          liabilityId: l.id,
          name: l.name || '',
          typeIndex: ti < 0 ? 0 : ti,
          accountIndex: ai,
          ownerIndex: oi,
          startDate: l.startDate || '',
          endDate: l.endDate || '',
          remark: l.remark || ''
        },
        liabError: ''
      })
    }).catch(fmt.toastError)
  },

  cancelLiabEdit() {
    this.setData({ liabEdit: { liabilityId: '', name: '', typeIndex: 0, accountIndex: 0, ownerIndex: 0, startDate: '', endDate: '', remark: '' } })
  },

  onLiabEditInput(e) {
    const key = e.currentTarget.dataset.key
    if (key === 'typeIndex' || key === 'accountIndex' || key === 'ownerIndex') {
      this.setData({ ['liabEdit.' + key]: Number(e.detail.value), liabError: '' })
      return
    }
    this.setData({ ['liabEdit.' + key]: e.detail.value, liabError: '' })
  },

  saveLiabEdit() {
    if (this.data.liabBusy) return
    const ed = this.data.liabEdit
    if (!ed.liabilityId) return
    const name = (ed.name || '').trim()
    if (!name) return this.setData({ liabError: '请输入负债名称' })
    const dateRe = /^\d{4}-\d{2}-\d{2}$/
    const startDate = (ed.startDate || '').trim()
    const endDate = (ed.endDate || '').trim()
    if (startDate && !dateRe.test(startDate)) return this.setData({ liabError: '开始日格式应为 YYYY-MM-DD，或留空' })
    if (endDate && !dateRe.test(endDate)) return this.setData({ liabError: '结束日格式应为 YYYY-MM-DD，或留空' })
    if (startDate && endDate && endDate < startDate) return this.setData({ liabError: '结束日不能早于开始日' })
    const body = {
      name,
      liabilityType: LIAB_TYPES[ed.typeIndex],
      accountId: this.data.accountIds[ed.accountIndex] || null,
      ownerUserId: this.data.liabOwnerIds[ed.ownerIndex] || null,
      startDate: startDate || null,
      endDate: endDate || null,
      remark: (ed.remark || '').trim() || null
    }
    this.setData({ liabBusy: true, liabError: '' })
    api.patchLiability(this.data.ledgerId, ed.liabilityId, body).then(() => {
      wx.showToast({ title: '负债已更新', icon: 'success' })
      this.setData({ liabBusy: false })
      this.cancelLiabEdit()
      this.loadLiabilities()
    }).catch((err) => this.setData({ liabBusy: false, liabError: err.message || '保存失败' }))
  },

  goLiabRepay(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=expense&liabilityId=' + id })
  }
})
