const api = require('../../utils/api')
const fmt = require('../../utils/format')

function roleLabelOf(r) {
  if (!r) return ''
  if (r.recordRole === 'reversal') return '冲红'
  if (r.recordRole === 'correction') return '更正'
  return '正常'
}

Page({
  data: {
    ledgerId: '',
    logicalId: '',
    loaded: false,
    error: '',
    item: null,
    effectiveExists: false,
    canWrite: false,
    archived: false,
    canRefund: false,
    refundedText: '0.00',
    refundableText: '',
    refunds: [],
    history: [],
    showHistory: false,
    metaRows: []
  },

  onLoad(query) {
    const app = getApp()
    if (!app.globalData.token || !app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    this.setData({
      ledgerId: app.globalData.ledgerId,
      logicalId: query.logicalRecordId || ''
    })
  },

  onShow() {
    if (!this.data.ledgerId || !this.data.logicalId) return
    this.loadLedger()
    this.load()
  },

  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('record.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },

  load() {
    const id = this.data.ledgerId
    const logicalId = this.data.logicalId
    Promise.all([
      api.recordDetail(id, logicalId),
      api.categories(id, false).catch(() => ({ income: [], expense: [] }))
    ]).then(([d, cats]) => {
      const colorMap = fmt.buildCategoryMap(cats)
      const raw = d.effective
      const eff = raw ? fmt.recordItem(raw, colorMap) : null
      if (eff) {
        eff.typeLabel = fmt.TYPE_LABEL[eff.businessType] || eff.businessType
        eff.roleText = roleLabelOf(raw)
      }
      const refunds = (d.refunds || []).map((r) => fmt.recordItem(r, colorMap))
      const history = (d.history || []).map((h) => ({
        operationId: h.operationId,
        createdAtText: fmt.formatTime(h.createdAt),
        actorName: h.actorName || '',
        periodShifted: !!h.periodShifted,
        reversal: h.reversal ? fmt.recordRow(h.reversal) : null,
        correction: h.correction ? fmt.recordRow(h.correction) : null
      }))
      const metaRows = []
      if (eff) {
        metaRows.push({ k: '类型 / 角色', v: eff.typeLabel + ' · ' + eff.roleText, strong: true })
        metaRows.push({ k: '业务日期', v: eff.businessDate })
        if (eff.categoryName || eff.categoryPath) {
          metaRows.push({ k: '类别', v: eff.categoryName || eff.categoryPath })
        }
        if (eff.accountText) metaRows.push({ k: '账户', v: eff.accountText })
        metaRows.push({ k: '归属人', v: eff.ownerText })
        if (eff.tagText) metaRows.push({ k: '标签', v: eff.tagText })
        if (raw.liabilityName) metaRows.push({ k: '关联负债', v: raw.liabilityName })
        if (raw.principalAmount !== null && raw.principalAmount !== undefined) {
          metaRows.push({
            k: '本金 / 利息',
            v: fmt.money(raw.principalAmount) + ' / ' + (raw.interestAmount === null || raw.interestAmount === undefined ? '0.00' : fmt.money(raw.interestAmount))
          })
        }
        if (eff.remark) metaRows.push({ k: '备注', v: eff.remark })
        if (raw.planId) {
          metaRows.push({ k: '长期计划', v: (raw.planName || raw.planId) + (raw.periodNo ? ' · 第 ' + raw.periodNo + ' 期' : '') })
        }
        if (raw.actorName) metaRows.push({ k: '记账人', v: raw.actorName + (raw.createdAt ? ' · ' + fmt.formatTime(raw.createdAt) : '') })
        metaRows.push({ k: '链上序号 seq', v: String(raw.seq === undefined || raw.seq === null ? '' : raw.seq) })
        metaRows.push({ k: '逻辑单号', v: raw.logicalRecordId || logicalId })
      }
      const refundable = d.refundableAmount === null || d.refundableAmount === undefined ? null : Number(d.refundableAmount)
      const canRefund = !!eff && eff.businessType === 'expense' && refundable !== null && refundable > 0
      this.setData({
        item: eff,
        effectiveExists: !!eff,
        canRefund,
        refundedText: fmt.money(d.refundedAmount || 0),
        refundableText: refundable === null ? '' : fmt.money(refundable),
        refunds,
        history,
        metaRows,
        loaded: true,
        error: ''
      })
    }).catch((err) => this.setData({ loaded: true, error: (err && err.message) || '加载失败' }))
  },

  toggleHistory() {
    this.setData({ showHistory: !this.data.showHistory })
  },

  goEdit() {
    if (!this.data.item) return
    wx.navigateTo({ url: '/pages/record-edit/record-edit?logicalRecordId=' + this.data.logicalId })
  },

  doRefund() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=refund&refundOf=' + this.data.logicalId })
  },

  doDelete() {
    fmt.confirmThen('删除流水', '删除将追加一条冲红记录（金额取反），历史保留可审计；原支出存在有效退款时需先处理退款。', () => {
      api.deleteRecord(this.data.ledgerId, this.data.logicalId).then(() => {
        wx.showToast({ title: '已冲红删除', icon: 'success' })
        this.load()
      }).catch(fmt.toastError)
    })
  },

  goAudit() {
    wx.navigateTo({ url: '/pages/audit/audit' })
  }
})
