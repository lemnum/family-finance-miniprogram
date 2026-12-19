const api = require('../../utils/api')
const fmt = require('../../utils/format')

function compact(obj) {
  if (!obj) return ''
  try {
    const s = JSON.stringify(obj)
    return s.length > 120 ? s.slice(0, 120) + '…' : s
  } catch (e) {
    return ''
  }
}

Page({
  data: {
    ledgerId: '',
    events: [],
    total: 0,
    verify: null,
    fromSeq: '1',
    verifiedText: '',
    canWriteRecord: false,
    archived: false,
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
    api.ledger(app.globalData.ledgerId).then((l) => {
      this.setData({ archived: l.status === 'archived' })
    }).catch(() => {})
    this.loadEvents()
  },
  loadEvents() {
    api.events(this.data.ledgerId, { page: 1, size: 50 }).then((res) => {
      const rows = (res.items || []).map((e) => ({
        id: e.id,
        action: e.action,
        actorName: e.actorName || '',
        targetText: (e.targetType || '') + (e.targetId ? ' · ' + e.targetId : ''),
        createdText: fmt.formatTime(e.createdAt),
        beforeText: compact(e.before),
        afterText: compact(e.after)
      }))
      this.setData({ events: rows, total: res.total || rows.length, error: '' })
    }).catch((err) => this.setData({ error: err.message || '加载配置事件失败' }))
  },
  onFromSeq(e) {
    this.setData({ fromSeq: e.detail.value })
  },
  verifyChain() {
    if (this.data.busy) return
    const n = parseInt(this.data.fromSeq, 10)
    if (!(n >= 1)) {
      this.setData({ error: '起始 seq 需为正整数' })
      return
    }
    this.setData({ busy: true, error: '', verify: null })
    api.verifyChain(this.data.ledgerId, n).then((v) => {
      this.setData({
        busy: false,
        verify: {
          ok: !!v.ok,
          okText: v.ok ? '链完整' : '链被破坏',
          checkedText: v.checkedFromSeq + ' ~ ' + v.checkedToSeq,
          totalRecords: v.totalRecords,
          headSeq: v.headSeq,
          headHash: v.headHash,
          firstBrokenSeq: v.firstBrokenSeq === null || v.firstBrokenSeq === undefined ? '' : String(v.firstBrokenSeq),
          message: v.message || '',
          verifiedText: fmt.formatTime(v.verifiedAt)
        }
      })
    }).catch((err) => {
      this.setData({ busy: false, error: err.message || '链校验失败' })
    })
  },
  goAllRecords() {
    wx.navigateTo({ url: '/pages/records/records?scope=all' })
  }
})
