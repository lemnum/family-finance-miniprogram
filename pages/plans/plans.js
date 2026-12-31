const api = require('../../utils/api')
const fmt = require('../../utils/format')

const PERIODS = ['month', 'quarter', 'year']

function mapPending(p) {
  if (!p) return null
  const src = p.source || {}
  let sourceText = ''
  if (src.usedPreset) sourceText = '按当期预设取值'
  else if (src.inheritedFromPendingId) sourceText = '沿用被跳过待办'
  else if (src.inheritedFromRecordId) sourceText = '继承上一笔流水'
  else sourceText = '首期填写'
  return {
    id: p.id,
    amount: p.amount,
    directionText: p.direction === 'income' ? '收入' : '支出',
    periodText: p.periodNo ? '第 ' + p.periodNo + ' 期' : '第 ' + p.occurrenceNo + ' 次',
    businessDate: p.businessDate,
    amountText: fmt.fenToYuan(p.amount),
    categoryName: p.categoryName || '未选类别',
    accountName: p.accountName || '',
    ownerName: p.ownerName || '公共支出',
    remark: p.remark || '',
    principalText: p.principalAmount === null || p.principalAmount === undefined ? '' : fmt.fenToYuan(p.principalAmount),
    interestText: p.interestAmount === null || p.interestAmount === undefined ? '' : fmt.fenToYuan(p.interestAmount),
    hasLiability: !!p.liabilityId,
    principalYuan: p.principalAmount === null || p.principalAmount === undefined ? '' : fmt.fenToYuan(p.principalAmount),
    interestYuan: p.interestAmount === null || p.interestAmount === undefined ? '' : fmt.fenToYuan(p.interestAmount),
    status: p.status,
    statusText: fmt.PENDING_STATUS_LABEL[p.status] || p.status,
    sourceText
  }
}

Page({
  data: {
    ledgerId: '',
    canWrite: false,
    archived: false,
    plans: [],
    visiblePlans: [],
    statusFilter: 'active',
    statusTabs: [
      { value: 'active', label: '进行中' },
      { value: 'paused', label: '已暂停' },
      { value: 'ended', label: '已结束' },
      { value: 'all', label: '全部' }
    ],
    showCreate: false,
    directionLabels: ['支出计划', '收入计划'],
    directionIndex: 0,
    periodLabels: ['按月', '按季', '按年'],
    periodIndex: 0,
    categories: { income: [], expense: [] },
    categoryLabels: ['请选择类别'],
    categoryIds: [''],
    categoryIndex: 0,
    accountLabels: ['不选择账户'],
    accountIds: [''],
    accountIndex: 0,
    ownerLabels: ['公共支出'],
    ownerIds: [''],
    ownerIndex: 0,
    liabilityLabels: ['不涉及负债'],
    liabilityIds: [''],
    liabilityIndex: 0,
    form: {
      name: '', periodNo: '', totalPeriods: '',
      firstAmount: '', firstDate: '', remark: '', principal: '', interest: ''
    },
    remindEnabled: true,
    today: fmt.today(),
    presetPanel: { planId: '', planName: '', hasPeriodNo: true, rows: [], targetNo: '', amount: '', remark: '' },
    presetEdit: {
      presetId: '', targetText: '', periodNo: null, occurrenceNo: null,
      amount: '', remark: '', categoryId: null, accountId: null, ownerUserId: null,
      tagIds: null, liabilityId: null, principalAmount: null, interestAmount: null, clearedFields: []
    },
    pendingFilter: 'all',
    pendingHistory: [],
    planDetail: null,
    pendingEdit: { pendingId: '', label: '', amount: '', businessDate: '', hasLiability: false, principal: '', interest: '' },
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
    this.setData({ ledgerId: app.globalData.ledgerId, pendingEdit: Object.assign({}, this.data.pendingEdit, { pendingId: '' }) })
    this.loadLedger()
    this.loadOptions()
    this.load()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('plan.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  loadOptions() {
    const id = this.data.ledgerId
    Promise.all([api.categories(id), api.accounts(id), api.members(id, 'active'), api.liabilities(id)]).then(([cats, accounts, members, liabs]) => {
      const categories = cats || { income: [], expense: [] }
      const activeAccounts = (accounts || []).filter((a) => a.status === 'active' && !a.hidden)
      const memberList = members || []
      const activeLiabs = (liabs || []).filter((l) => l.status === 'active')
      this.setData({
        categories,
        accountLabels: ['不选择账户'].concat(activeAccounts.map((a) => a.name + (a.tailNo ? '（' + a.tailNo + '）' : ''))),
        accountIds: [''].concat(activeAccounts.map((a) => a.id)),
        ownerLabels: ['公共支出'].concat(memberList.map((m) => m.nickname || m.username)),
        ownerIds: [''].concat(memberList.map((m) => m.userId)),
        liabilityLabels: ['不涉及负债'].concat(activeLiabs.map((l) => l.name + ' · 剩余 ' + fmt.fenToYuan(l.remainingPrincipal))),
        liabilityIds: [''].concat(activeLiabs.map((l) => l.id))
      }, () => this.refreshCategories())
    }).catch(fmt.toastError)
  },
  refreshCategories() {
    const dir = this.data.directionIndex === 0 ? 'expense' : 'income'
    const leaves = fmt.flattenLeaves((this.data.categories || {})[dir] || [], '', []).filter((c) => c.status !== 'disabled')
    this.setData({
      categoryLabels: ['请选择类别'].concat(leaves.map((c) => c.label)),
      categoryIds: [''].concat(leaves.map((c) => c.id)),
      categoryIndex: 0
    })
  },
  load() {
    api.plans(this.data.ledgerId).then((list) => {
      const rows = (list || []).map((p) => ({
        id: p.id,
        name: p.name,
        direction: p.direction,
        directionText: p.direction === 'income' ? '收入' : '支出',
        periodText: fmt.PERIOD_LABEL[p.period] || p.period,
        periodNo: p.periodNo,
        hasPeriodNo: p.periodNo !== null && p.periodNo !== undefined,
        periodNoText: p.periodNo !== null && p.periodNo !== undefined ? '第 ' + p.periodNo + ' 期' : '无期号',
        occurrenceNo: p.occurrenceNo,
        totalPeriodsText: p.totalPeriods ? p.totalPeriods + ' 期' : '不限',
        status: p.status,
        statusText: fmt.PLAN_STATUS_LABEL[p.status] || p.status,
        pending: mapPending(p.currentPending),
        canPause: p.status === 'active',
        canResume: p.status === 'paused',
        canEnd: p.status !== 'ended'
      }))
      const visiblePlans = this.filterPlans(rows, this.data.statusFilter)
      this.setData({ plans: rows, visiblePlans, error: '' })
      this.loadPendingHistory()
    }).catch((err) => this.setData({ error: err.message || '加载失败' }))
  },

  filterPlans(rows, filter) {
    if (!filter || filter === 'all') return rows || []
    return (rows || []).filter((r) => r.status === filter)
  },

  switchStatus(e) {
    const status = e.currentTarget.dataset.status
    if (status === this.data.statusFilter) return
    this.setData({
      statusFilter: status,
      visiblePlans: this.filterPlans(this.data.plans, status)
    })
  },
  loadPendingHistory() {
    api.pendings(this.data.ledgerId, { status: this.data.pendingFilter }).then((list) => {
      const rows = (list || []).map((p) => {
        const m = mapPending(p)
        return Object.assign({}, m, {
          planName: p.planName || '',
          directionText: p.direction === 'income' ? '收入' : '支出'
        })
      })
      this.setData({ pendingHistory: rows })
    }).catch(() => {})
  },
  filterPendings(e) {
    const filter = e.currentTarget.dataset.filter
    if (filter === this.data.pendingFilter) return
    this.setData({ pendingFilter: filter })
    this.loadPendingHistory()
  },
  openPlanDetail(e) {
    const id = e.currentTarget.dataset.id
    api.plan(this.data.ledgerId, id).then((p) => {
      const cur = mapPending(p.currentPending)
      this.setData({
        planDetail: {
          id: p.id,
          name: p.name,
          status: p.status,
          canPause: p.status === 'active',
          canResume: p.status === 'paused',
          canEnd: p.status !== 'ended',
          hasPeriodNo: p.periodNo !== null && p.periodNo !== undefined,
          periodNo: p.periodNo,
          occurrenceNo: p.occurrenceNo,
          pending: cur,
          directionText: p.direction === 'income' ? '收入计划' : '支出计划',
          periodText: fmt.PERIOD_LABEL[p.period] || p.period,
          statusText: fmt.PLAN_STATUS_LABEL[p.status] || p.status,
          remindText: p.remindEnabled ? '开启' : '关闭',
          periodNoText: p.periodNo === null || p.periodNo === undefined ? '无期号' : '第 ' + p.periodNo + ' 期（当前游标）',
          occurrenceText: '第 ' + p.occurrenceNo + ' 次',
          totalText: p.totalPeriods ? p.totalPeriods + ' 期' : '不限',
          createdAtText: fmt.formatTime(p.createdAt),
          updatedAtText: fmt.formatTime(p.updatedAt),
          pausedText: p.pausedAt ? fmt.formatTime(p.pausedAt) : '',
          pendingText: cur
            ? cur.periodText + ' · ' + cur.directionText + ' · ' + cur.amountText + ' 元 · 到期 ' + cur.businessDate + ' · ' + cur.statusText
            : '当前无活跃待办'
        },
        error: ''
      })
    }).catch(fmt.toastError)
  },

  closePlanDetail() {
    this.setData({ planDetail: null })
  },

  detailConfirmPending() {
    const pd = this.data.planDetail
    if (!pd || !pd.pending) return
    this.setData({ planDetail: null })
    this.confirmPending({ currentTarget: { dataset: { id: pd.pending.id } } })
  },

  detailEditPending() {
    const pd = this.data.planDetail
    if (!pd || !pd.pending) return
    this.setData({ planDetail: null })
    this.editPending({ currentTarget: { dataset: { id: pd.pending.id, label: pd.name + ' ' + pd.pending.periodText } } })
  },

  detailSkipPending() {
    const pd = this.data.planDetail
    if (!pd || !pd.pending) return
    this.setData({ planDetail: null })
    this.skipPending({ currentTarget: { dataset: { id: pd.pending.id } } })
  },

  detailPause() {
    const pd = this.data.planDetail
    if (!pd) return
    this.setData({ planDetail: null })
    this.pausePlan({ currentTarget: { dataset: { id: pd.id } } })
  },

  detailResume() {
    const pd = this.data.planDetail
    if (!pd) return
    this.setData({ planDetail: null })
    this.resumePlan({ currentTarget: { dataset: { id: pd.id } } })
  },

  detailEnd() {
    const pd = this.data.planDetail
    if (!pd) return
    this.setData({ planDetail: null })
    this.endPlan({ currentTarget: { dataset: { id: pd.id } } })
  },

  detailOpenPresets() {
    const pd = this.data.planDetail
    if (!pd) return
    this.setData({ planDetail: null })
    this.openPresets({ currentTarget: { dataset: { id: pd.id, name: pd.name, hasPeriodNo: pd.hasPeriodNo } } })
  },

  detailCorrectCursor() {
    const pd = this.data.planDetail
    if (!pd) return
    this.setData({ planDetail: null })
    this.correctCursor({
      currentTarget: {
        dataset: {
          id: pd.id,
          value: pd.hasPeriodNo ? pd.periodNo : pd.occurrenceNo,
          hasPeriodno: pd.hasPeriodNo
        }
      }
    })
  },
  toggleCreate() {
    this.setData({
      showCreate: !this.data.showCreate,
      error: '',
      form: {
        name: '', periodNo: '', totalPeriods: '', firstAmount: '',
        firstDate: fmt.today(), remark: '', principal: '', interest: ''
      }
    })
  },
  closeCreate() {
    this.setData({ showCreate: false, error: '' })
  },

  onFormInput(e) {
    this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  onDirectionChange(e) {
    this.setData({ directionIndex: Number(e.detail.value), error: '' }, () => this.refreshCategories())
  },
  onPeriodChange(e) { this.setData({ periodIndex: Number(e.detail.value) }) },
  onCategoryChange(e) { this.setData({ categoryIndex: Number(e.detail.value) }) },
  onAccountChange(e) { this.setData({ accountIndex: Number(e.detail.value) }) },
  onOwnerChange(e) { this.setData({ ownerIndex: Number(e.detail.value) }) },
  onLiabilityChange(e) { this.setData({ liabilityIndex: Number(e.detail.value) }) },
  onFirstDate(e) { this.setData({ 'form.firstDate': e.detail.value }) },
  onRemindChange(e) { this.setData({ remindEnabled: e.detail.value }) },
  submitCreate() {
    if (this.data.busy) return
    const f = this.data.form
    const name = (f.name || '').trim()
    if (!name) return this.setData({ error: '请输入计划名称' })
    const amount = fmt.positiveFen(f.firstAmount)
    if (isNaN(amount)) return this.setData({ error: '首期金额需大于 0' })
    const categoryId = this.data.categoryIds[this.data.categoryIndex]
    if (!categoryId) return this.setData({ error: '请选择首期类别' })
    const direction = this.data.directionIndex === 0 ? 'expense' : 'income'
    const body = {
      name,
      direction,
      period: PERIODS[this.data.periodIndex],
      remindEnabled: !!this.data.remindEnabled,
      first: {
        amount,
        businessDate: f.firstDate,
        categoryId
      }
    }
    if ((f.periodNo || '').trim() !== '') {
      const pn = parseInt(f.periodNo, 10)
      if (!(pn > 0)) return this.setData({ error: '起始期号需为正整数，或留空表示无期号' })
      body.periodNo = pn
    }
    if ((f.totalPeriods || '').trim() !== '') {
      const tp = parseInt(f.totalPeriods, 10)
      if (!(tp > 0)) return this.setData({ error: '总期数需为正整数或留空' })
      body.totalPeriods = tp
    }
    const acc = this.data.accountIds[this.data.accountIndex]
    if (acc) body.first.accountId = acc
    const owner = this.data.ownerIds[this.data.ownerIndex]
    if (owner) body.first.ownerUserId = owner
    body.first.tagIds = []
    if ((f.remark || '').trim()) body.first.remark = f.remark.trim()
    if (direction === 'expense') {
      const liab = this.data.liabilityIds[this.data.liabilityIndex]
      if (liab) {
        const pHas = (f.principal || '').trim() !== ''
        const iHas = (f.interest || '').trim() !== ''
        if (!pHas && !iHas) return this.setData({ error: '关联负债时请至少填写本金或利息一项；整笔按支出请选「不涉及负债」' })
        body.first.liabilityId = liab
        if (pHas && iHas) {
          const p = fmt.yuanToFen(f.principal)
          const it = fmt.yuanToFen(f.interest)
          if (isNaN(p) || p < 0) return this.setData({ error: '本金格式不正确' })
          if (isNaN(it) || it < 0) return this.setData({ error: '利息格式不正确' })
          if (p + it !== amount) return this.setData({ error: '本金 + 利息需等于首期金额；也可清空其中一项由系统推导' })
          body.first.principalAmount = p
          body.first.interestAmount = it
        } else if (pHas) {
          const p = fmt.yuanToFen(f.principal)
          if (isNaN(p) || p < 0) return this.setData({ error: '本金格式不正确' })
          body.first.principalAmount = p
        } else if (iHas) {
          const it = fmt.yuanToFen(f.interest)
          if (isNaN(it) || it < 0) return this.setData({ error: '利息格式不正确' })
          body.first.interestAmount = it
        }
      }
    }
    this.setData({ busy: true, error: '' })
    api.createPlan(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '计划已创建', icon: 'success' })
      this.setData({ busy: false, showCreate: false })
      this.load()
    }).catch((err) => this.setData({ busy: false, error: err.message || '创建失败' }))
  },
  confirmPending(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('确认入账', '确认后生成正式流水，并自动生成下一笔待办。', () => {
      api.confirmPending(this.data.ledgerId, id, {}).then((res) => {
        wx.showToast({ title: res.nextPending ? '已入账，已生成下期待办' : '已入账，系列结束', icon: 'none' })
        this.load()
      }).catch(fmt.toastError)
    })
  },
  skipPending(e) {
    const id = e.currentTarget.dataset.id
    fmt.confirmThen('跳过本期待办', '跳过后不生成流水，立即生成下一笔待办（继承最近一笔流水）。', () => {
      api.skipPending(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已跳过并生成下一条', icon: 'none' })
        this.load()
      }).catch(fmt.toastError)
    })
  },
  editPending(e) {
    const id = e.currentTarget.dataset.id
    const label = e.currentTarget.dataset.label
    let cur = null
    this.data.plans.forEach((p) => {
      if (p.pending && p.pending.id === id) cur = p.pending
    })
    if (!cur) return
    this.setData({
      pendingEdit: {
        pendingId: id, label,
        amount: fmt.fenToYuan(cur.amount),
        businessDate: cur.businessDate,
        hasLiability: !!cur.hasLiability,
        principal: cur.principalYuan || '',
        interest: cur.interestYuan || ''
      },
      error: ''
    })
  },
  cancelPendingEdit() {
    this.setData({ pendingEdit: { pendingId: '', label: '', amount: '', businessDate: '', hasLiability: false, principal: '', interest: '' } })
  },
  onPendingAmount(e) { this.setData({ 'pendingEdit.amount': e.detail.value, error: '' }) },
  onPendingDate(e) { this.setData({ 'pendingEdit.businessDate': e.detail.value }) },
  onPendingPrincipal(e) { this.setData({ 'pendingEdit.principal': e.detail.value, error: '' }) },
  onPendingInterest(e) { this.setData({ 'pendingEdit.interest': e.detail.value, error: '' }) },
  savePendingEdit() {
    const pe = this.data.pendingEdit
    if (!pe.pendingId) return
    const fen = fmt.positiveFen(pe.amount)
    if (isNaN(fen)) return this.setData({ error: '金额需大于 0' })
    const body = { amount: fen, businessDate: pe.businessDate }
    if (pe.hasLiability) {
      const pTxt = (pe.principal || '').trim()
      const iTxt = (pe.interest || '').trim()
      if (!pTxt && !iTxt) return this.setData({ error: '关联负债时请至少填写本金或利息一项' })
      let pFen = null
      let iFen = null
      if (pTxt !== '') {
        pFen = fmt.yuanToFen(pTxt)
        if (isNaN(pFen) || pFen < 0) return this.setData({ error: '本金格式不正确' })
      }
      if (iTxt !== '') {
        iFen = fmt.yuanToFen(iTxt)
        if (isNaN(iFen) || iFen < 0) return this.setData({ error: '利息格式不正确' })
      }
      if (pFen !== null && iFen !== null && pFen + iFen !== fen) {
        return this.setData({ error: '本金 + 利息需等于待办金额；也可清空其中一项由系统推导' })
      }
      body.principalAmount = pFen
      body.interestAmount = iFen
    }
    api.patchPending(this.data.ledgerId, pe.pendingId, body).then(() => {
      wx.showToast({ title: '待办已修改', icon: 'success' })
      this.cancelPendingEdit()
      this.load()
    }).catch(fmt.toastError)
  },
  pausePlan(e) {
    api.pausePlan(this.data.ledgerId, e.currentTarget.dataset.id).then(() => {
      wx.showToast({ title: '已暂停', icon: 'none' })
      this.load()
    }).catch(fmt.toastError)
  },
  resumePlan(e) {
    api.resumePlan(this.data.ledgerId, e.currentTarget.dataset.id).then(() => {
      wx.showToast({ title: '已恢复（按最小期数顺延）', icon: 'none' })
      this.load()
    }).catch(fmt.toastError)
  },
  endPlan(e) {
    fmt.confirmThen('结束计划', '结束后不可恢复，当前活跃待办将被跳过；已入账流水不受影响。', () => {
      api.endPlan(this.data.ledgerId, e.currentTarget.dataset.id).then(() => {
        wx.showToast({ title: '已结束', icon: 'none' })
        this.load()
      }).catch(fmt.toastError)
    })
  },
  correctCursor(e) {
    const id = e.currentTarget.dataset.id
    const hasPeriodNo = e.currentTarget.dataset.hasPeriodno === true || e.currentTarget.dataset.hasPeriodno === 'true'
    const value = e.currentTarget.dataset.value
    wx.showModal({
      title: hasPeriodNo ? '校正当前期号' : '校正当前发生序号',
      editable: true,
      content: String(value || ''),
      placeholderText: hasPeriodNo ? '输入当前待办期号（正整数）' : '输入当前待办序号（正整数）',
      success: (r) => {
        if (!r.confirm) return
        const n = parseInt(r.content, 10)
        if (!(n > 0)) return wx.showToast({ title: '请输入正整数', icon: 'none' })
        const body = hasPeriodNo ? { periodNo: n } : { occurrenceNo: n }
        api.patchPlan(this.data.ledgerId, id, body).then(() => {
          wx.showToast({ title: '已校正', icon: 'success' })
          this.load()
        }).catch(fmt.toastError)
      }
    })
  },
  openPresets(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    const hasPeriodNo = e.currentTarget.dataset.hasPeriodno === true || e.currentTarget.dataset.hasPeriodno === 'true'
    this.setData({
      presetPanel: { planId: id, planName: name, hasPeriodNo, rows: [], targetNo: '', amount: '', remark: '' }
    })
    this.loadPresets()
  },
  closePresets() {
    this.setData({
      presetPanel: { planId: '', planName: '', hasPeriodNo: true, rows: [], targetNo: '', amount: '', remark: '' },
      presetEdit: {
        presetId: '', targetText: '', periodNo: null, occurrenceNo: null,
        amount: '', remark: '', categoryId: null, accountId: null, ownerUserId: null,
        tagIds: null, liabilityId: null, principalAmount: null, interestAmount: null, clearedFields: []
      }
    })
  },
  loadPresets() {
    const pp = this.data.presetPanel
    if (!pp.planId) return
    api.presets(this.data.ledgerId, pp.planId).then((list) => {
      const rows = (list || []).map((p) => ({
        id: p.id,
        targetText: p.periodNo !== null && p.periodNo !== undefined ? '第 ' + p.periodNo + ' 期' : '第 ' + p.occurrenceNo + ' 次',
        amountText: p.amount === null || p.amount === undefined ? '继承' : fmt.fenToYuan(p.amount),
        remark: p.remark || '',
        clearedText: (p.clearedFields || []).join(', '),
        liabilityId: p.liabilityId || '',
        categoryId: p.categoryId || '',
        raw: {
          periodNo: p.periodNo === undefined ? null : p.periodNo,
          occurrenceNo: p.occurrenceNo === undefined ? null : p.occurrenceNo,
          amount: p.amount === undefined ? null : p.amount,
          categoryId: p.categoryId === undefined ? null : p.categoryId,
          accountId: p.accountId === undefined ? null : p.accountId,
          ownerUserId: p.ownerUserId === undefined ? null : p.ownerUserId,
          tagIds: p.tagIds === undefined ? null : p.tagIds,
          remark: p.remark === undefined ? null : p.remark,
          liabilityId: p.liabilityId === undefined ? null : p.liabilityId,
          principalAmount: p.principalAmount === undefined ? null : p.principalAmount,
          interestAmount: p.interestAmount === undefined ? null : p.interestAmount,
          clearedFields: p.clearedFields || []
        }
      }))
      this.setData({ 'presetPanel.rows': rows })
    }).catch(fmt.toastError)
  },
  startEditPreset(e) {
    const id = e.currentTarget.dataset.id
    const row = this.data.presetPanel.rows.find((r) => r.id === id)
    if (!row || !row.raw) return
    const r = row.raw
    this.setData({
      presetEdit: {
        presetId: id,
        targetText: row.targetText,
        periodNo: r.periodNo,
        occurrenceNo: r.occurrenceNo,
        amount: r.amount === null || r.amount === undefined ? '' : fmt.fenToYuan(r.amount),
        remark: r.remark || '',
        categoryId: r.categoryId,
        accountId: r.accountId,
        ownerUserId: r.ownerUserId,
        tagIds: r.tagIds,
        liabilityId: r.liabilityId,
        principalAmount: r.principalAmount,
        interestAmount: r.interestAmount,
        clearedFields: r.clearedFields || []
      },
      error: ''
    })
  },
  cancelEditPreset() {
    this.setData({
      presetEdit: {
        presetId: '', targetText: '', periodNo: null, occurrenceNo: null,
        amount: '', remark: '', categoryId: null, accountId: null, ownerUserId: null,
        tagIds: null, liabilityId: null, principalAmount: null, interestAmount: null, clearedFields: []
      }
    })
  },
  onPresetEditInput(e) {
    this.setData({ ['presetEdit.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  saveEditPreset() {
    const pe = this.data.presetEdit
    const pp = this.data.presetPanel
    if (!pe.presetId || !pp.planId) return
    const body = {
      periodNo: pe.periodNo,
      occurrenceNo: pe.occurrenceNo,
      remark: (pe.remark || '').trim() || null,
      categoryId: pe.categoryId,
      accountId: pe.accountId,
      ownerUserId: pe.ownerUserId,
      tagIds: pe.tagIds,
      liabilityId: pe.liabilityId,
      principalAmount: pe.principalAmount,
      interestAmount: pe.interestAmount,
      clearedFields: pe.clearedFields || []
    }
    const aTxt = (pe.amount || '').trim()
    if (aTxt === '') {
      body.amount = null
    } else {
      const fen = fmt.yuanToFen(aTxt)
      if (isNaN(fen) || fen === 0) return this.setData({ error: '覆盖金额不能为 0，留空表示继承' })
      body.amount = fen
    }
    api.updatePreset(this.data.ledgerId, pp.planId, pe.presetId, body).then(() => {
      wx.showToast({ title: '预设已更新', icon: 'success' })
      this.cancelEditPreset()
      this.loadPresets()
    }).catch((err) => this.setData({ error: err.message || '保存预设失败' }))
  },
  onPresetInput(e) {
    this.setData({ ['presetPanel.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  addPreset() {
    const pp = this.data.presetPanel
    if (!pp.planId) return
    const no = parseInt(pp.targetNo, 10)
    if (!(no > 0)) return this.setData({ error: '目标期号/序号需为正整数' })
    const body = { clearedFields: [] }
    if (pp.hasPeriodNo) body.periodNo = no
    else body.occurrenceNo = no
    if ((pp.amount || '').trim() !== '') {
      const fen = fmt.yuanToFen(pp.amount)
      if (isNaN(fen) || fen === 0) return this.setData({ error: '覆盖金额不能为 0' })
      body.amount = fen
    }
    if ((pp.remark || '').trim() !== '') body.remark = pp.remark.trim()
    api.createPreset(this.data.ledgerId, pp.planId, body).then(() => {
      wx.showToast({ title: '预设已保存', icon: 'success' })
      this.setData({ 'presetPanel.targetNo': '', 'presetPanel.amount': '', 'presetPanel.remark': '', error: '' })
      this.loadPresets()
    }).catch((err) => this.setData({ error: err.message || '保存预设失败' }))
  },
  deletePreset(e) {
    const pp = this.data.presetPanel
    const presetId = e.currentTarget.dataset.id
    fmt.confirmThen('删除预设', '删除后该期不再覆盖，生成待办时改为从上一笔继承。', () => {
      api.deletePreset(this.data.ledgerId, pp.planId, presetId).then(() => {
        wx.showToast({ title: '已删除', icon: 'none' })
        this.loadPresets()
      }).catch(fmt.toastError)
    })
  }
})
