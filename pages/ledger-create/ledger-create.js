const api = require('../../utils/api')
const { toastError } = require('../../utils/format')

Page({
  data: {
    name: '',
    templates: [],
    templateIndex: -1,
    templateNames: ['不使用模板'],
    busy: false,
    error: ''
  },
  onLoad() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    api.categoryTemplates().then((list) => {
      const templates = list || []
      this.setData({
        templates,
        templateNames: ['不使用模板'].concat(templates.map((t) => t.templateName + '（' + t.categoryCount + ' 类）'))
      })
    }).catch(() => {})
  },
  onNameInput(e) {
    this.setData({ name: e.detail.value, error: '' })
  },
  onTemplateChange(e) {
    this.setData({ templateIndex: Number(e.detail.value) - 1 })
  },
  submit() {
    const name = (this.data.name || '').trim()
    if (!name) {
      this.setData({ error: '请输入账本名称' })
      return
    }
    const body = { name, currency: 'CNY' }
    if (this.data.templateIndex >= 0 && this.data.templates[this.data.templateIndex]) {
      body.templateKey = this.data.templates[this.data.templateIndex].templateKey
    }
    this.setData({ busy: true, error: '' })
    api.createLedger(body).then((ledger) => {
      getApp().setLedger(ledger)
      wx.reLaunch({ url: '/pages/index/index' })
    }).catch((err) => {
      this.setData({ error: err.message || '创建失败' })
    }).finally(() => this.setData({ busy: false }))
  }
})
