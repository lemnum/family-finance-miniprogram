const api = require('../../utils/api')
const fmt = require('../../utils/format')

const ASSET_TYPES = ['wealth', 'stock', 'bond', 'property', 'other']

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    assets: [],
    accounts: [],
    accountLabels: [],
    accountIds: [],
    diffCategoryLabels: ['不指定（差额归未分类）'],
    diffCategoryIds: [''],
    showCreate: false,
    assetTypeLabels: ASSET_TYPES.map((t) => fmt.ASSET_TYPE_LABEL[t]),
    assetTypeIndex: 0,
    form: {
      name: '', code: '', costAmount: '', totalUnits: '', unitLabel: '份',
      startDate: '', endDate: '', expectedReturn: '', remark: ''
    },
    createAccountIndex: 0,
    excludeFromNetWorth: false,
    today: fmt.today(),
    extract: {
      assetId: '', assetName: '', remainingUnits: 0, remainingCostText: '',
      units: '', receivedAmount: '', businessDate: '', remark: '', accountIndex: 0, diffIndex: 0
    },
    edit: { assetId: '', name: '', code: '', startDate: '', endDate: '', expectedReturn: '', remark: '' },
    busy: false,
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
    this.setData({ ledgerId: app.globalData.ledgerId })
    this.loadLedger()
    this.loadOptions()
    this.load()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('asset.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  loadOptions() {
    const ledgerId = this.data.ledgerId
    Promise.all([
      api.accounts(ledgerId),
      api.categories(ledgerId)
    ]).then(([accounts, cats]) => {
      const active = (accounts || []).filter((a) => a.status === 'active')
      const catsObj = cats || { income: [], expense: [] }
      const leaves = fmt.flattenLeaves(catsObj.income || [], '', []).concat(fmt.flattenLeaves(catsObj.expense || [], '', []))
      this.setData({
        accounts: active,
        accountLabels: active.map((a) => a.name + (a.tailNo ? '（' + a.tailNo + '）' : '') + ' · 余额 ' + fmt.fenToYuan(a.balance)),
        accountIds: active.map((a) => a.id),
        extract: Object.assign({}, this.data.extract, { businessDate: fmt.today() }),
        diffCategoryLabels: ['不指定（差额归未分类）'].concat(leaves.map((c) => (c.direction === 'income' ? '[收] ' : '[支] ') + c.label)),
        diffCategoryIds: [''].concat(leaves.map((c) => c.id))
      })
      this.load()
    }).catch(fmt.toastError)
  },
  load() {
    api.assets(this.data.ledgerId, {}).then((list) => {
      const rows = (list || []).map((a) => ({
        id: a.id,
        name: a.name,
        assetType: a.assetType,
        accountId: a.accountId,
        typeText: fmt.ASSET_TYPE_LABEL[a.assetType] || a.assetType,
        code: a.code || '',
        costText: fmt.fenToYuan(a.costAmount),
        remainingCostText: fmt.fenToYuan(a.remainingCost),
        totalUnits: a.totalUnits,
        remainingUnits: a.remainingUnits,
        unitLabel: a.unitLabel || '份',
        status: a.status,
        statusText: fmt.ASSET_STATUS_LABEL[a.status] || a.status,
        excludeFromNetWorth: !!a.excludeFromNetWorth,
        accountName: (this.data.accounts.find((x) => x.id === a.accountId) || {}).name || '',
        startDate: a.startDate || '',
        endDate: a.endDate || '',
        expectedReturnText: a.expectedReturn === null || a.expectedReturn === undefined ? '' : fmt.fenToYuan(a.expectedReturn),
        remark: a.remark || ''
      }))
      this.setData({ assets: rows, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },
  toggleCreate() {
    this.setData({ showCreate: !this.data.showCreate, error: '' })
  },
  onFormInput(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  onAssetTypeChange(e) {
    this.setData({ assetTypeIndex: Number(e.detail.value) })
  },
  onStartDate(e) { this.setData({ 'form.startDate': e.detail.value }) },
  onEndDate(e) { this.setData({ 'form.endDate': e.detail.value }) },
  onCreateAccountChange(e) { this.setData({ createAccountIndex: Number(e.detail.value) }) },
  onExcludeChange(e) { this.setData({ excludeFromNetWorth: e.detail.value }) },
  submitCreate() {
    if (this.data.busy) return
    const f = this.data.form
    const name = (f.name || '').trim()
    if (!name) return this.setData({ error: '请输入资产名称' })
    const cost = fmt.positiveFen(f.costAmount)
    if (isNaN(cost)) return this.setData({ error: '买入成本需大于 0' })
    const units = parseInt(f.totalUnits, 10)
    if (!(units > 0)) return this.setData({ error: '总份数需为正整数' })
    const accountId = this.data.accountIds[this.data.createAccountIndex]
    if (!accountId) return this.setData({ error: '请先创建有效支付账户' })
    const body = {
      name,
      assetType: ASSET_TYPES[this.data.assetTypeIndex],
      costAmount: cost,
      totalUnits: units,
      unitLabel: (f.unitLabel || '份').trim(),
      accountId,
      businessDate: fmt.today(),
      excludeFromNetWorth: !!this.data.excludeFromNetWorth
    }
    if ((f.code || '').trim()) body.code = f.code.trim()
    if (f.startDate) body.startDate = f.startDate
    if (f.endDate) body.endDate = f.endDate
    if (f.expectedReturn !== '') {
      const er = fmt.yuanToFen(f.expectedReturn)
      if (isNaN(er)) return this.setData({ error: '预期收益格式不正确' })
      body.expectedReturn = er
    }
    if ((f.remark || '').trim()) body.remark = f.remark.trim()
    this.setData({ busy: true, error: '' })
    api.createAsset(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '买入已入账', icon: 'success' })
      this.setData({
        busy: false, showCreate: false, assetTypeIndex: 0, excludeFromNetWorth: false, createAccountIndex: 0,
        form: { name: '', code: '', costAmount: '', totalUnits: '', unitLabel: '份', startDate: '', endDate: '', expectedReturn: '', remark: '' }
      })
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },
  startExtract(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.assets.find((a) => a.id === id)
    if (!item) return
    let accountIndex = this.data.accounts.findIndex((a) => a.id === e.currentTarget.dataset.accountId)
    if (accountIndex < 0) accountIndex = 0
    this.setData({
      extract: {
        assetId: id, assetName: item.name, remainingUnits: item.remainingUnits,
        remainingCostText: item.remainingCostText, units: '', receivedAmount: '',
        businessDate: fmt.today(), remark: '', accountIndex, diffIndex: 0
      },
      error: ''
    })
  },
  cancelExtract() {
    this.setData({ extract: Object.assign({}, this.data.extract, { assetId: '' }) })
  },
  onExtractInput(e) {
    this.setData({ ['extract.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  onExtractAccount(e) { this.setData({ 'extract.accountIndex': Number(e.detail.value) }) },
  onExtractDiff(e) { this.setData({ 'extract.diffIndex': Number(e.detail.value) }) },
  onExtractDate(e) { this.setData({ 'extract.businessDate': e.detail.value }) },
  submitExtract() {
    const ex = this.data.extract
    if (!ex.assetId) return
    const units = parseInt(ex.units, 10)
    if (!(units > 0) || units > ex.remainingUnits) {
      return this.setData({ error: '提取份数需为 1–' + ex.remainingUnits + ' 的整数' })
    }
    const received = fmt.yuanToFen(ex.receivedAmount)
    if (isNaN(received) || received < 0) {
      return this.setData({ error: '到账金额格式不正确' })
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
    this.setData({ busy: true, error: '' })
    api.extractAsset(this.data.ledgerId, ex.assetId, body).then((res) => {
      let msg = '已提取'
      if (res.diffRecord) {
        msg = res.diffRecord.specialFlag === 'investment_loss' ? '已提取（差额记投资亏损）' : '已提取（差额记投资收益）'
      }
      wx.showToast({ title: msg, icon: 'none' })
      this.setData({ busy: false, extract: Object.assign({}, this.data.extract, { assetId: '' }) })
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '提取失败' }))
  },
  startEdit(e) {
    const id = e.currentTarget.dataset.id
    api.asset(this.data.ledgerId, id).then((a) => {
      this.setData({
        edit: {
          assetId: a.id,
          name: a.name || '',
          code: a.code || '',
          startDate: a.startDate || '',
          endDate: a.endDate || '',
          expectedReturn: a.expectedReturn === null || a.expectedReturn === undefined ? '' : fmt.fenToYuan(a.expectedReturn),
          remark: a.remark || ''
        },
        error: ''
      })
    }).catch(fmt.toastError)
  },
  cancelEdit() {
    this.setData({ edit: { assetId: '', name: '', code: '', startDate: '', endDate: '', expectedReturn: '', remark: '' } })
  },
  onEditInput(e) {
    this.setData({ ['edit.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  saveEdit() {
    if (this.data.busy) return
    const ed = this.data.edit
    if (!ed.assetId) return
    const name = (ed.name || '').trim()
    if (!name) return this.setData({ error: '请输入资产名称' })
    const dateRe = /^\d{4}-\d{2}-\d{2}$/
    const startDate = (ed.startDate || '').trim()
    const endDate = (ed.endDate || '').trim()
    if (startDate && !dateRe.test(startDate)) return this.setData({ error: '开始日格式应为 YYYY-MM-DD，或留空' })
    if (endDate && !dateRe.test(endDate)) return this.setData({ error: '结束日格式应为 YYYY-MM-DD，或留空' })
    if (startDate && endDate && endDate < startDate) return this.setData({ error: '结束日不能早于开始日' })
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
      if (isNaN(er)) return this.setData({ error: '预期收益格式不正确' })
      body.expectedReturn = er
    }
    this.setData({ busy: true, error: '' })
    api.patchAsset(this.data.ledgerId, ed.assetId, body).then(() => {
      wx.showToast({ title: '资产已更新', icon: 'success' })
      this.setData({ busy: false })
      this.cancelEdit()
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '保存失败' }))
  },
  toggleExclude(e) {
    const id = e.currentTarget.dataset.id
    const cur = !!e.currentTarget.dataset.value
    api.patchAsset(this.data.ledgerId, id, { excludeFromNetWorth: !cur }).then(() => {
      wx.showToast({ title: !cur ? '已排除首页总资产' : '已计入首页总资产', icon: 'none' })
      this.load()
    }).catch(fmt.toastError)
  },
  changeStatus(e) {
    const id = e.currentTarget.dataset.id
    const status = e.currentTarget.dataset.status
    fmt.confirmThen('变更资产状态', '确认将状态改为「' + (fmt.ASSET_STATUS_LABEL[status] || status) + '」？置为 sold 需要剩余份数为 0，且不可回到持有中。', () => {
      api.patchAsset(this.data.ledgerId, id, { status }).then(() => {
        wx.showToast({ title: '已更新', icon: 'success' })
        this.load()
      }).catch(fmt.toastError)
    })
  }
})
