const api = require('../../utils/api')

/**
 * 系统配置：只放行白名单内的项（registration_* / sms_*），值域由服务端判定（1031）。
 *
 * 页面不在本地重复一份值域规则——写两份必然漂移，改了一边忘了另一边，
 * 用户就会遇到"输入框说可以、保存时说不行"。这里只负责把值画成合适的样子：
 *   - bool：开 / 关二选一
 *   - 邀请方式：code / phone 多选
 *   - int：数字输入
 *   - 其他字符串：文本输入
 */
Page({
  data: {
    /** loading | error | forbidden | ready */
    state: 'loading',
    errorText: '',

    items: [],

    /** 正在编辑的那一项（null = 弹层关着） */
    editing: null,
    editValue: '',
    /** 邀请方式多选的渲染数据 [{code,label,selected}]（WXML 表达式不能调 indexOf，选中态在 JS 里算好） */
    channelOptions: [],
    saving: false
  },

  onShow() {
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh())
  },

  async load() {
    this.setData({ state: this.data.items.length ? this.data.state : 'loading', errorText: '' })
    try {
      const items = await api.adminConfig()
      this.setData({ state: 'ready', items: (items || []).map(decorate) })
    } catch (err) {
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      if (err.httpStatus === 403 || err.code === 3001 || err.code === 3007) {
        this.setData({ state: 'forbidden' })
        return
      }
      this.setData({ state: 'error', errorText: err.message || '加载失败' })
    }
  },

  // ------------------------------------------------------------------ 编辑

  onOpenEdit(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.items[index]
    if (!item || this.data.saving) return
    if (!item.editable) {
      wx.showToast({ title: '这一项只能看，不能在这里改', icon: 'none' })
      return
    }
    const selected = item.kind === 'channels' ? splitList(item.value) : []
    this.setData({
      editing: item,
      editValue: item.kind === 'channels' ? '' : item.value,
      channelOptions: item.kind === 'channels' ? buildChannelOptions(selected) : []
    })
  },

  onCloseEdit() {
    this.setData({ editing: null, editValue: '', channelOptions: [] })
  },

  onEditInput(e) {
    this.setData({ editValue: (e.detail.value || '').trim() })
  },

  onPickBool(e) {
    this.setData({ editValue: e.currentTarget.dataset.value })
  },

  onToggleChannel(e) {
    const value = e.currentTarget.dataset.value
    const current = this.data.channelOptions
      .filter((o) => o.selected)
      .map((o) => o.code)
    const index = current.indexOf(value)
    if (index >= 0) current.splice(index, 1)
    else current.push(value)
    this.setData({ channelOptions: buildChannelOptions(current) })
  },

  /** 弹层内部的空处理器：挡住点击，别让它冒泡到遮罩上把弹层关掉 */
  noop() {},

  async onSave() {
    const editing = this.data.editing
    if (!editing || this.data.saving) return
    const value = editing.kind === 'channels'
      ? this.data.channelOptions.filter((o) => o.selected).map((o) => o.code).join(',')
      : this.data.editValue
    if (!value) {
      wx.showToast({ title: '这一项不能为空', icon: 'none' })
      return
    }

    this.setData({ saving: true })
    try {
      await api.putAdminConfig(editing.key, value)
      this.setData({ saving: false, editing: null, editValue: '', channelOptions: [] })
      await this.load()
      wx.showToast({ title: '已生效', icon: 'none' })
    } catch (err) {
      this.setData({ saving: false })
      if (isAuthError(err)) {
        wx.reLaunch({ url: '/pages/login/login' })
        return
      }
      // 值域错误就地留在弹层里显示，让人看着说明改；关掉弹层只会让他重新点一遍
      wx.showModal({ title: '没有保存', content: err.message || '请稍后再试', showCancel: false })
    }
  },

  onRetry() {
    this.setData({ state: 'loading' })
    this.load()
  },

  onBack() {
    wx.navigateBack()
  }
})

const CONFIG_LABELS = {
  registration_open: '允许自助注册',
  registration_invite_channels: '注册邀请方式',
  registration_invite_ttl_hours: '邀请默认有效期（小时）',
  registration_invite_max_uses: '邀请默认可用次数',
  sms_interval_seconds: '同手机号发送间隔（秒）',
  sms_daily_per_phone: '同手机号每日上限',
  sms_hourly_per_ip: '同 IP 每小时上限',
  sms_daily_total_alert: '全站日发送告警线'
}

const CHANNEL_LABELS = { code: '邀请码', phone: '手机号' }

function kindOf(item) {
  if (item.key === 'registration_invite_channels') return 'channels'
  if (item.valueType === 'bool') return 'bool'
  if (item.valueType === 'int') return 'int'
  return 'text'
}

function valueText(item) {
  if (item.kind === 'bool') return item.value === 'true' ? '开' : '关'
  if (item.kind === 'channels') {
    return splitList(item.value).map((c) => CHANNEL_LABELS[c] || c).join('、') || '未选'
  }
  return item.value
}

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part)
}

function buildChannelOptions(selected) {
  return ['code', 'phone'].map((code) => ({
    code,
    label: CHANNEL_LABELS[code],
    selected: selected.indexOf(code) >= 0
  }))
}

function decorate(item) {
  const kind = kindOf(item)
  return Object.assign({}, item, {
    kind,
    label: CONFIG_LABELS[item.key] || item.key,
    hint: item.remark || '',
    valueText: valueText(Object.assign({}, item, { kind })),
    editable: (item.editableBy || []).length > 0,
    updatedText: item.updatedAt ? formatTime(item.updatedAt) : '还没改过'
  })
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
