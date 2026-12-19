const api = require('../../utils/api')
const fmt = require('../../utils/format')

Page({
  data: {
    ledgerId: '',
    logicalId: '',
    loaded: false,
    effective: null,
    effectiveExists: false,
    refundedText: '0.00',
    refundableText: '',
    refunds: [],
    history: [],
    canWrite: false,
    archived: false,
    canRefund: false,
    error: ''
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
    api.recordDetail(this.data.ledgerId, this.data.logicalId).then((d) => {
      const eff = d.effective ? fmt.recordRow(d.effective) : null
      if (eff) eff.roleText = eff.roleLabel
      const refunds = (d.refunds || []).map((r) => fmt.recordRow(r))
      const history = (d.history || []).map((h) => ({
        operationId: h.operationId,
        createdAtText: fmt.formatTime(h.createdAt),
        actorName: h.actorName || '',
        periodShifted: !!h.periodShifted,
        reversal: h.reversal ? fmt.recordRow(h.reversal) : null,
        correction: h.correction ? fmt.recordRow(h.correction) : null
      }))
      this.setData({
        effective: eff,
        effectiveExists: !!eff,
        canRefund: !!eff && eff.businessType === 'expense',
        refundedText: fmt.fenToYuan(d.refundedAmount),
        refundableText: d.refundableAmount === null || d.refundableAmount === undefined ? '' : fmt.fenToYuan(d.refundableAmount),
        refunds,
        history,
        loaded: true,
        error: ''
      })
    }).catch((err) => this.setData({ loaded: true, error: err.message || '加载失败' }))
  },
  goEdit() {
    if (!this.data.effective) return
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
  }
})
