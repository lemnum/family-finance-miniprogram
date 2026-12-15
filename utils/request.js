// 统一请求封装：基地址从 App 的 globalData 注入，不写死在代码里。
function request(options) {
  const base = getApp().globalData.apiBase || ''
  return new Promise((resolve, reject) => {
    wx.request({
      ...options,
      url: base + options.url,
      success: resolve,
      fail: reject
    })
  })
}

module.exports = { request }
