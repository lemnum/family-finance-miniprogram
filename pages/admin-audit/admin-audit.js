const api = require('../../utils/api')

/**
 * 操作记录：谁、在什么时候、把什么改成了什么。
 *
 * 这一页存在的理由不是"审计合规"，而是**回答"这个号怎么突然进不去了"**。
 * 所以每条记录都要能直接读出"从什么变成什么"，而不是让人去解析一段 JSON。
 *
 * 前后值由服务端原样存（before / after），这一页负责翻译成人话：
 * 原始值留在库里，翻译只发生在展示层——以后加一种动作，不用动历史数据。
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',

    items: [],
    page: 1,
    size: 20,
    total: 0,
    hasMore: false,
    loadingMore: false
  },

  onShow() {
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
      const data = await api.adminLogs({ page, size: this.data.size })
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

  onRetry() {
    this.setData({ state: 'loading' })
    this.reload()
  },

  onBack() {
    wx.navigateBack()
  }
})

const STATUS_TEXT = { active: '正常', disabled: '已停用', pending: '待激活' }
const ROLE_TEXT = { ROLE_ADMIN: '系统管理员', ROLE_NORMAL: '普通用户' }
const TARGET_TEXT = {
  user: '账号',
  system_config: '系统配置',
  registration_invite: '注册邀请',
  ledger_role_template: '角色模板'
}
const CONFIG_TEXT = {
  registration_open: '允许自助注册',
  registration_invite_channels: '注册邀请方式',
  registration_invite_ttl_hours: '邀请默认有效期',
  registration_invite_max_uses: '邀请默认可用次数',
  sms_interval_seconds: '同手机号发送间隔',
  sms_daily_per_phone: '同手机号每日上限',
  sms_hourly_per_ip: '同 IP 每小时上限',
  sms_daily_total_alert: '全站日发送告警线'
}
const CHANNEL_TEXT = { code: '邀请码', phone: '手机号' }
const CAP_TEXT = { max_ledgers: '可创建账本数' }
const PERM_TEXT = {
  'record.write': '记账',
  'plan.write': '长期计划',
  'budget.write': '预算',
  'asset.write': '资产',
  'liability.write': '负债',
  'tag.write': '标签',
  'category.write': '类别',
  'account.write': '账户'
}

function decorate(row) {
  const before = row.before
  const after = row.after
  return Object.assign({}, row, {
    timeText: formatTime(row.createdAt),
    actionText: actionText(row.action),
    targetText: TARGET_TEXT[row.targetType] || row.targetType || '',
    targetIdShort: shortId(row.targetId),
    changeText: changeText(row.action, before, after),
    operatorText: row.operatorUserId ? '管理员 #' + shortId(row.operatorUserId) : '管理员'
  })
}

function actionText(action) {
  if (action === 'user.status.update') return '改账号状态'
  if (action === 'user.role.update') return '改角色'
  if (action === 'user.capability.update') return '改能力额度'
  if (action === 'config.write') return '改系统配置'
  if (action === 'invite.create') return '生成注册邀请'
  if (action === 'invite.revoke') return '撤销注册邀请'
  if (action === 'ledger_role_template.write') return '改角色模板权限'
  return action || '未知操作'
}

/**
 * "前 → 后"的一句话。读不出来时返回空串而不是抛错：
 * 一条历史记录的格式变了，不该让整页显示不出来。
 */
function changeText(action, before, after) {
  try {
    const b = asMap(before)
    const a = asMap(after)
    if (action === 'user.status.update') {
      return (STATUS_TEXT[b.status] || b.status || '—') + ' → ' + (STATUS_TEXT[a.status] || a.status || '—')
    }
    if (action === 'user.role.update') {
      const from = asList(before).map((code) => ROLE_TEXT[code] || code).join('、') || '无'
      const to = asList(after).map((code) => ROLE_TEXT[code] || code).join('、') || '无'
      return from + ' → ' + to
    }
    if (action === 'user.capability.update') {
      const items = Array.isArray(a.items) ? a.items : []
      const parts = items.map((it) => {
        const code = it && it.capCode ? it.capCode : ''
        const val = it && it.capValue !== undefined && it.capValue !== null ? it.capValue : ''
        return (CAP_TEXT[code] || code || '额度') + ' → ' + val
      })
      return parts.join('，')
    }
    if (action === 'config.write') {
      const key = a.key || b.key || ''
      const label = CONFIG_TEXT[key] || key || '某项设置'
      const from = configValueText(key, b.value)
      const to = configValueText(key, a.value)
      return label + '：' + from + ' → ' + to
    }
    if (action === 'invite.create') {
      const channel = a.channel === 'phone' ? '手机号邀请' : '邀请码'
      const code = a.code ? ' ' + a.code : ''
      const max = a.maxUses ? '（可用 ' + a.maxUses + ' 次）' : ''
      return '生成' + channel + code + max
    }
    if (action === 'invite.revoke') {
      return '状态 pending → revoked（立即失效）'
    }
    if (action === 'ledger_role_template.write') {
      const perm = PERM_TEXT[a.permCode || b.permCode] || a.permCode || b.permCode || '权限'
      const from = allowText(b.allow)
      const to = allowText(a.allow)
      return perm + '：' + from + ' → ' + to
    }
  } catch (e) {
    return ''
  }
  const text = after === null || after === undefined ? before : after
  return text === null || text === undefined ? '' : JSON.stringify(text)
}

function configValueText(key, value) {
  if (value === null || value === undefined || value === '') return '未设置'
  const v = String(value)
  if (key === 'registration_open') return v === 'true' ? '开' : '关'
  if (key === 'registration_invite_channels') {
    return v.split(',').map((c) => CHANNEL_TEXT[c.trim()] || c.trim()).join('、')
  }
  return v
}

function allowText(allow) {
  if (allow === 1 || allow === '1' || allow === true) return '允许'
  if (allow === 0 || allow === '0' || allow === false) return '不允许'
  return '—'
}

function asMap(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}

function asList(v) {
  return Array.isArray(v) ? v : []
}

function shortId(id) {
  if (!id) return '—'
  const s = String(id)
  return s.length > 8 ? s.slice(-6) : s
}

function formatTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function isAuthError(err) {
  return !!(err && (err.httpStatus === 401 || err.code === 2001 || err.code === 2002 || err.code === 2003))
}
