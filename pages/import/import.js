const api = require('../../utils/api')

const SOURCES = [
  { value: 'wechat', label: '微信支付' },
  { value: 'alipay', label: '支付宝' }
]

const STEPS = {
  wechat: [
    '微信 → 我 → 服务 → 钱包 → 账单 → 常见问题 → 下载账单',
    '用途选「用于个人对账」，选时间范围（建议按月）并填写邮箱',
    '微信会把加密压缩包发到邮箱；解压密码在微信支付消息里',
    '把压缩包保存到手机后回到这里选择文件，填入解压密码（也可先解压只选 CSV）'
  ],
  alipay: [
    '支付宝 → 我的 → 账单 → 右上角「…」→ 开具交易流水证明 → 用于个人对账',
    '选时间范围（建议按月）并填写邮箱，收到带密码的压缩包',
    '解压密码在支付宝消息里；回到这里直接选压缩包并填密码（也可先解压选 CSV / XLSX）'
  ]
}

const RULE_TYPE_LABEL = { account: '支付方式→账户', category: '关键词→类别', owner: '支付方式→归属人', skip: '支付方式→默认跳过' }

function fileSizeText(size) {
  const n = Number(size) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(2) + ' MB'
}

Page({
  data: {
    ledgerId: '',
    ledgerName: '',
    archived: false,
    canWrite: false,
    state: 'loading', // loading | ready | noLogin | error
    errorText: '',

    sources: SOURCES,
    source: 'wechat',
    steps: STEPS.wechat,

    file: null, // { path, name, sizeText, isZip }
    password: '',
    zipEncrypted: false,
    parsing: false,
    error: '',

    rules: [],
    rulesLoading: false
  },

  onLoad() {
    this.draftLoaded = false
    // 预览页返回后不保留旧文件选择
    wx.removeStorageSync('import_draft')
  },

  onShow() {
    const app = getApp()
    if (!app.globalData.token) {
      this.setData({ state: 'noLogin' })
      return
    }
    const ledgerId = app.globalData.ledgerId
    if (!ledgerId) {
      this.setData({ state: 'error', errorText: '还没有选择账本' })
      return
    }
    if (ledgerId !== this.data.ledgerId) {
      this.setData({ ledgerId, state: 'loading', file: null, error: '' })
    }
    this.loadLedger()
    this.loadRules()
  },

  loadLedger() {
    const id = this.data.ledgerId
    return api.ledger(id).then((l) => {
      const perms = (l && l.permissions) || []
      const canWrite = !!l && (l.isOwner || perms.indexOf('record.write') >= 0)
      this.setData({
        state: 'ready',
        ledgerName: (l && l.name) || '',
        archived: !!l && l.status === 'archived',
        canWrite
      })
    }).catch((err) => {
      if (err && (err.code === 2001 || err.code === 2002 || err.code === 2003 || err.httpStatus === 401)) {
        this.setData({ state: 'noLogin' })
        return
      }
      this.setData({ state: 'error', errorText: (err && err.message) || '加载失败' })
    })
  },

  loadRules() {
    const id = this.data.ledgerId
    if (!id) return
    this.setData({ rulesLoading: true })
    api.importRules(id).then((list) => {
      const rules = (list || []).map((r) => ({
        id: r.id,
        ruleTypeLabel: RULE_TYPE_LABEL[r.ruleType] || r.ruleType,
        matchKey: r.matchKey,
        targetText: r.ruleType === 'owner'
          ? (r.targetId ? (r.targetName || '未知成员') : '公共')
          : (r.ruleType === 'skip' ? '默认跳过（不入账）' : (r.targetName || '目标已失效')),
        scope: r.scope === 'private' ? 'private' : 'shared',
        scopeLabel: r.scope === 'private' ? '仅自己' : '共享'
      }))
      this.setData({ rules, rulesLoading: false })
    }).catch(() => {
      this.setData({ rulesLoading: false })
    })
  },

  onPickSource(e) {
    const value = e.currentTarget.dataset.value
    if (value === this.data.source) return
    this.setData({ source: value, steps: STEPS[value], error: '' })
  },

  onChooseFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['csv', 'xlsx', 'zip'],
      success: (res) => {
        const f = res && res.tempFiles && res.tempFiles[0]
        if (!f) return
        const name = f.name || ''
        const isZip = /\.zip$/i.test(name)
        this.setData({
          file: { path: f.path, name, sizeText: fileSizeText(f.size), isZip },
          zipEncrypted: isZip,
          error: ''
        })
      }
    })
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value })
  },

  onClearFile() {
    this.setData({ file: null, password: '', zipEncrypted: false, error: '' })
  },

  onRefreshRules() {
    this.loadRules()
  },

  onParse() {
    if (this.data.parsing) return
    if (this.data.archived) {
      this.setData({ error: '账本已归档，只读状态不能导入' })
      return
    }
    if (!this.data.canWrite) {
      this.setData({ error: '没有该账本的记账权限' })
      return
    }
    const f = this.data.file
    if (!f) {
      this.setData({ error: '请先选择账单文件' })
      return
    }
    if (f.isZip && !String(this.data.password || '').trim()) {
      this.setData({ error: '请填写压缩包的解压密码（微信 / 支付宝消息里查看）' })
      return
    }
    this.setData({ parsing: true, error: '' })
    api.importPreview(this.data.ledgerId, {
      filePath: f.path,
      source: this.data.source,
      password: String(this.data.password || '').trim()
    }).then((payload) => {
      wx.setStorageSync('import_draft', {
        ledgerId: this.data.ledgerId,
        source: this.data.source,
        fileName: f.name,
        payload
      })
      this.setData({ parsing: false })
      wx.navigateTo({ url: '/pages/import-preview/import-preview' })
    }).catch((err) => {
      this.setData({ parsing: false, error: (err && err.message) || '解析失败，请检查文件格式' })
    })
  },

  onDeleteRule(e) {
    const id = e.currentTarget.dataset.id
    const key = e.currentTarget.dataset.key
    wx.showModal({
      title: '删除映射规则',
      content: '删除后下次导入不再自动套用「' + key + '」，确定删除？',
      success: (r) => {
        if (!r.confirm) return
        api.deleteImportRule(this.data.ledgerId, id).then(() => {
          wx.showToast({ title: '已删除', icon: 'none' })
          this.loadRules()
        }).catch((err) => {
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' })
        })
      }
    })
  },

  onRetry() {
    this.setData({ state: 'loading', errorText: '' })
    this.loadLedger()
    this.loadRules()
  },

  onOpenLogin() {
    wx.reLaunch({ url: '/pages/login/login' })
  },

  onOpenRecords() {
    wx.switchTab({ url: '/pages/records/records' })
  }
})
