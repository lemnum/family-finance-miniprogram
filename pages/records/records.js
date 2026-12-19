const api = require('../../utils/api')
const fmt = require('../../utils/format')

Page({
  data: {
    ledgerId: '',
    items: [],
    page: 1,
    hasMore: false,
    loading: false,
    scope: 'effective',
    typeFilter: '',
    typeOptions: [
      { value: '', label: '全部' },
      { value: 'expense', label: '支出' },
      { value: 'income', label: '收入' },
      { value: 'refund', label: '退款' },
      { value: 'transfer', label: '调拨' },
      { value: 'opening', label: '期初' },
      { value: 'adjustment', label: '调整' }
    ],
    error: ''
  },
  onLoad(query) {
    if (query && query.scope === 'all') this.setData({ scope: 'all' })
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
    this.setData({ ledgerId: app.globalData.ledgerId, page: 1, items: [] })
    this.load()
  },
  params() {
    const p = { page: this.data.page, size: 20, scope: this.data.scope }
    if (this.data.typeFilter) p.businessType = this.data.typeFilter
    return p
  },
  load() {
    if (this.data.loading) return
    this.setData({ loading: true, error: '' })
    const page = this.data.page
    api.records(this.data.ledgerId, this.params()).then((res) => {
      const mapped = (res.items || []).map((r) => {
        const row = fmt.recordRow(r)
        row.key = r.id
        row.id = r.id
        return row
      })
      this.setData({
        items: page === 1 ? mapped : this.data.items.concat(mapped),
        hasMore: res.hasMore,
        page: res.page
      })
    }).catch((err) => {
      this.setData({ error: err.message || '加载失败' })
    }).finally(() => this.setData({ loading: false }))
  },
  reload() {
    this.setData({ page: 1, items: [] })
    this.load()
  },
  switchScope(e) {
    const scope = e.currentTarget.dataset.scope
    if (scope === this.data.scope) return
    this.setData({ scope })
    this.reload()
  },
  switchType(e) {
    this.setData({ typeFilter: e.currentTarget.dataset.type })
    this.reload()
  },
  loadMore() {
    if (!this.data.hasMore || this.data.loading) return
    this.setData({ page: this.data.page + 1 })
    this.load()
  },
  onItemTap(e) {
    const logicalId = e.currentTarget.dataset.logical
    if (!logicalId) return
    wx.navigateTo({ url: '/pages/record-detail/record-detail?logicalRecordId=' + logicalId })
  },
  goCreate() {
    wx.navigateTo({ url: '/pages/record-edit/record-edit?type=expense' })
  }
})
