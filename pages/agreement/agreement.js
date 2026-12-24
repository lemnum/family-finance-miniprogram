const docs = require('./content')

/**
 * 协议页：用户协议与隐私策略共用一页，用 `?type=user|privacy` 区分。
 * 纯静态文本，不依赖登录态与接口；文案在 content.js。
 */
Page({
  data: {
    doc: null
  },

  onLoad(options) {
    const key = options && options.type === 'privacy' ? 'privacy' : 'user'
    const doc = docs[key]
    this.setData({ doc })
    if (doc) wx.setNavigationBarTitle({ title: doc.title })
  }
})
