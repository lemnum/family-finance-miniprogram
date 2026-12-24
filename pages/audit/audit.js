const api = require('../../utils/api')
const fmt = require('../../utils/format')

const PAGE_SIZE = 30

const FIELD_LABEL = {
  name: '名称',
  status: '状态',
  roleCode: '角色',
  presetRoleCode: '预设角色',
  permCode: '权限项',
  allow: '授权',
  inviteeType: '邀请方式',
  inviteeValue: '被邀请人',
  ttlHours: '有效期（小时）',
  creditLimit: '信用额度',
  liabilityType: '负债类型',
  assetType: '资产类型',
  type: '类型',
  costAmount: '成本',
  principal: '本金',
  openingRecord: '期初记录',
  excludeFromNetWorth: '不计入净资产',
  ownerMemberId: '创建者',
  parentId: '上级类别',
  color: '颜色',
  sortOrder: '排序',
  remark: '备注',
  direction: '收支方向'
}

const STATUS_VALUE = {
  active: '启用',
  disabled: '停用',
  archived: '已归档',
  removed: '已移除',
  revoked: '已撤销',
  pending: '待确认',
  frozen: '已冻结',
  settled: '已结清',
  closed: '已关闭'
}

const ROLE_VALUE = { owner: '创建者', maintainer: '维护者', auditor: '审计者' }

const INVITEE_TYPE_VALUE = { phone: '手机号', username: '用户名', qrcode: '邀请码' }

// ULID 形态的标识不外露，只提示「已变更」
function isIdLike(v) {
  return typeof v === 'string' && /^[0-9A-Z]{20,30}$/.test(v)
}

function formatValue(key, v) {
  if (v === null || v === undefined || v === '') return '无'
  if (typeof v === 'boolean') {
    if (key === 'allow') return v ? '允许' : '不允许'
    return v ? '是' : '否'
  }
  if (key === 'status') return STATUS_VALUE[v] || String(v)
  if (key === 'roleCode' || key === 'presetRoleCode') return ROLE_VALUE[v] || String(v)
  if (key === 'permCode') return fmt.LEDGER_PERM_LABEL[v] || String(v)
  if (key === 'direction') return fmt.DIRECTION_LABEL[v] || String(v)
  if (key === 'inviteeType') return INVITEE_TYPE_VALUE[v] || String(v)
  if (typeof v === 'number' && /(Amount|Limit|costAmount|principal)/.test(key)) return fmt.yuan(v)
  if (Array.isArray(v)) {
    const arr = v.map((x) => (isIdLike(x) ? '一项' : String(x)))
    return arr.length ? arr.join('、') : '无'
  }
  if (typeof v === 'object') {
    const text = Object.keys(v).map((k) => (FIELD_LABEL[k] || k) + '=' + formatValue(k, v[k])).join('，')
    return text ? text.slice(0, 40) : '无'
  }
  const s = String(v)
  return isIdLike(s) ? '一项' : s
}

// before / after 差异 → 可读的变更行
function buildChanges(before, after) {
  const b = before && typeof before === 'object' ? before : {}
  const a = after && typeof after === 'object' ? after : {}
  const keys = []
  Object.keys(b).forEach((k) => {
    if (keys.indexOf(k) < 0) keys.push(k)
  })
  Object.keys(a).forEach((k) => {
    if (keys.indexOf(k) < 0) keys.push(k)
  })
  const lines = []
  keys.forEach((k) => {
    const hasB = Object.prototype.hasOwnProperty.call(b, k)
    const hasA = Object.prototype.hasOwnProperty.call(a, k)
    const bv = b[k]
    const av = a[k]
    if (hasB && hasA && bv === av) return
    const label = FIELD_LABEL[k] || k
    // 关联标识类字段不展示 ULID，只说明发生了变更
    if (/(Id|Ids)$/.test(k)) {
      let text = '已变更'
      if (!hasB) text = '已设置'
      else if (!hasA) text = '已清除'
      lines.push({ key: k, label, text })
      return
    }
    if (hasB && hasA) {
      lines.push({ key: k, label, text: formatValue(k, bv) + ' → ' + formatValue(k, av) })
    } else if (hasA) {
      lines.push({ key: k, label, text: formatValue(k, av) })
    } else {
      lines.push({ key: k, label, text: formatValue(k, bv) + ' → 无' })
    }
  })
  return lines
}

function eventRow(e) {
  const targetType = fmt.targetTypeLabel(e.targetType || '')
  return {
    id: e.id,
    actionLabel: fmt.actionLabel(e.action) || '未知动作',
    actorName: e.actorName || '未知成员',
    targetLabel: targetType || '记录',
    createdText: fmt.formatTime(e.createdAt),
    changes: buildChanges(e.before, e.after)
  }
}

Page({
  data: {
    ledgerId: '',
    state: 'loading',
    errorMsg: '',
    events: [],
    total: 0,
    page: 1,
    hasMore: false,
    loadingMore: false,
    verify: null,
    fromSeq: '1',
    archived: false,
    busy: false,
    verifyError: ''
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
    this.loadEvents(true)
  },

  onPullDownRefresh() {
    this.loadEvents(true).then(() => wx.stopPullDownRefresh(), () => wx.stopPullDownRefresh())
  },

  loadEvents(reset) {
    const page = reset ? 1 : this.data.page + 1
    if (reset) {
      this.setData({ state: 'loading', errorMsg: '', verifyError: '' })
    } else {
      if (this.data.loadingMore || !this.data.hasMore) return Promise.resolve()
      this.setData({ loadingMore: true })
    }
    return api.events(this.data.ledgerId, { page, size: PAGE_SIZE }).then((res) => {
      const items = (res.items || []).map(eventRow)
      const total = res.total || 0
      const merged = reset ? items : this.data.events.concat(items)
      this.setData({
        events: merged,
        total,
        page,
        hasMore: merged.length < total && items.length > 0,
        loadingMore: false,
        state: 'ready'
      })
    }).catch((err) => {
      if (reset) {
        this.setData({ state: 'error', errorMsg: (err && err.message) || '加载配置事件失败' })
      } else {
        this.setData({ loadingMore: false })
        fmt.toastError(err)
      }
    })
  },

  loadMore() {
    this.loadEvents(false)
  },

  retry() {
    this.loadEvents(true)
  },

  onFromSeq(e) {
    this.setData({ fromSeq: e.detail.value })
  },

  verifyChain() {
    if (this.data.busy) return
    const n = parseInt(this.data.fromSeq, 10)
    if (!(n >= 1)) {
      this.setData({ verifyError: '起始 seq 需为正整数' })
      return
    }
    this.setData({ busy: true, verifyError: '', verify: null })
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
          headHashShort: (v.headHash || '').slice(0, 16),
          firstBrokenSeq: v.firstBrokenSeq === null || v.firstBrokenSeq === undefined ? '' : String(v.firstBrokenSeq),
          message: v.message || '',
          verifiedText: fmt.formatTime(v.verifiedAt)
        }
      })
    }).catch((err) => {
      this.setData({ busy: false, verifyError: (err && err.message) || '链校验失败' })
    })
  },

  goAllRecords() {
    wx.navigateTo({ url: '/pages/records/records?scope=all' })
  }
})
