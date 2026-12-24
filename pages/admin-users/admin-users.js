const api = require('../../utils/api')

/** 筛选档：全部 / 正常 / 已停用 / 待激活。状态值由后端 listUsers 校验。 */
const STATUS_TABS = [
  { value: '', label: '全部' },
  { value: 'active', label: '正常' },
  { value: 'disabled', label: '已停用' },
  { value: 'pending', label: '待激活' }
]

/**
 * 用户管理：列表 / 搜索 / 按状态筛。
 *
 * 搜索走服务端（keyword 同时匹配用户名、昵称），不在本地过滤：
 * 列表是分页的，本地过滤只能搜"已经加载的那几页"，用户会以为"这个人不存在"。
 * 分页用触底加载：一页 20 条够滑很久，比页码按钮顺手。
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',

    tabs: STATUS_TABS,
    keyword: '',
    /** '' 全部 | active | disabled | pending */
    status: '',

    items: [],
    page: 1,
    size: 20,
    total: 0,
    hasMore: false,
    loadingMore: false
  },

  onShow() {
    // 从详情页返回时列表可能已经变了（启停 / 改角色），每次显示都重新拉第一页
    this.reload()
  },

  onPullDownRefresh() {
    this.reload().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loadingMore) {
      this.load(this.data.page + 1)
    }
  },

  reload() {
    return this.load(1)
  },

  async load(page) {
    const first = page === 1
    this.setData({
      state: first && !this.data.items.length ? 'loading' : this.data.state,
      errorText: '',
      loadingMore: !first
    })
    try {
      const data = await api.adminUsers({
        keyword: this.data.keyword,
        status: this.data.status,
        page,
        size: this.data.size
      })
      const rows = (data.items || []).map(decorate)
      const total = data.total || 0
      const items = first ? rows : this.data.items.concat(rows)
      this.setData({
        state: 'ready',
        items,
        page,
        total,
        hasMore: items.length < total,
        loadingMore: false
      })
    } catch (err) {
      this.setData({ loadingMore: false })
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err.httpStatus === 403 || err.code === 3001 || err.code === 3007) {
        this.setData({ state: 'forbidden' })
        return
      }
      if (first) {
        this.setData({ state: 'error', errorText: err.message || '加载失败' })
      } else {
        wx.showToast({ title: err.message || '加载失败', icon: 'none' })
      }
    }
  },

  onKeywordInput(e) {
    this.setData({ keyword: (e.detail.value || '').trim() })
  },

  /** 只在点键盘的"搜索"时查：每输入一个字就请求一次，既费流量又会让结果乱闪 */
  onSearch() {
    this.reload()
  },

  onClearKeyword() {
    this.setData({ keyword: '' })
    this.reload()
  },

  onSelectStatus(e) {
    const status = e.currentTarget.dataset.status || ''
    if (status === this.data.status) return
    this.setData({ status })
    this.reload()
  },

  onOpenUser(e) {
    const { id } = e.currentTarget.dataset
    wx.navigateTo({ url: '/pages/admin-user/admin-user?id=' + id })
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.reload()
  },

  onBack() {
    wx.navigateBack()
  }
})

const STATUS_TEXT = { active: '正常', disabled: '已停用', pending: '待激活' }
const STATUS_CLASS = { active: 'active', disabled: 'disabled', pending: 'pending' }
const SOURCE_TEXT = { self: '自助注册', admin: '管理员创建', invite: '邀请注册' }

/** 列表项加工：状态翻成人话、角色标签拼好 */
function decorate(item) {
  const app = getApp()
  const me = app.globalData.me || {}
  const roles = item.roles || []
  const tags = []
  if (item.isAdmin || roles.indexOf('ROLE_ADMIN') >= 0) tags.push('管理员')
  tags.push(SOURCE_TEXT[item.registerSource] || item.registerSource || '')
  return Object.assign({}, item, {
    initial: initial(item.nickname || item.username || '?'),
    statusText: STATUS_TEXT[item.status] || item.status,
    statusClass: STATUS_CLASS[item.status] || 'pending',
    tags: tags.filter((t) => t).join(' · '),
    self: !!(me && me.id && me.id === item.id),
    registeredText: formatTime(item.registeredAt)
  })
}

function initial(name) {
  const s = String(name || '').trim()
  return s ? s.slice(0, 1).toUpperCase() : '?'
}

function formatTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function isAuthError(err) {
  return !!(err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003))
}
