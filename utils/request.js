// 统一请求封装：Bearer token、响应壳拆包、错误对象 {code, message, httpStatus}
function buildQuery(params) {
  if (!params) return ''
  const parts = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
  return parts.length ? '?' + parts.join('&') : ''
}

function request(options) {
  const app = getApp()
  const base = app.globalData.apiBase || ''
  const token = app.globalData.token || wx.getStorageSync('token') || ''
  const method = options.method || 'GET'
  const url = base + options.url + buildQuery(options.params)
  const header = { 'Content-Type': 'application/json' }
  if (options.auth !== false && token) header.Authorization = 'Bearer ' + token
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      data: options.data === undefined ? undefined : options.data,
      header,
      success(res) {
        const body = res.data
        if (res.statusCode >= 200 && res.statusCode < 300 && body && body.code === 0) {
          resolve(body.data)
          return
        }
        const code = body && typeof body.code === 'number' ? body.code : 9001
        const message = (body && body.message) || '请求失败'
        if ((res.statusCode === 401 || code === 2001 || code === 2002 || code === 2003) && options.auth !== false) {
          app.clearLogin()
        }
        reject({ code, message, httpStatus: res.statusCode })
      },
      fail(err) {
        reject({ code: 9001, message: '网络异常，请检查网络连接', httpStatus: 0, raw: err })
      }
    })
  })
}

function get(url, params) {
  return request({ url, method: 'GET', params })
}
function post(url, data) {
  return request({ url, method: 'POST', data: data || {} })
}
function put(url, data) {
  return request({ url, method: 'PUT', data: data || {} })
}
function patch(url, data) {
  return request({ url, method: 'PATCH', data: data || {} })
}
function del(url, data) {
  return request({ url, method: 'DELETE', data: data || {} })
}

// 文件上传（multipart/form-data，字段名固定 file）：账单导入预览用
function upload(url, filePath, formData) {
  const app = getApp()
  const base = app.globalData.apiBase || ''
  const token = app.globalData.token || wx.getStorageSync('token') || ''
  const header = {}
  if (token) header.Authorization = 'Bearer ' + token
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: base + url,
      filePath,
      name: 'file',
      formData: formData || {},
      header,
      success(res) {
        let body = res.data
        if (typeof body === 'string') {
          try { body = JSON.parse(body) } catch (e) { body = null }
        }
        if (res.statusCode >= 200 && res.statusCode < 300 && body && body.code === 0) {
          resolve(body.data)
          return
        }
        const code = body && typeof body.code === 'number' ? body.code : (res.statusCode === 413 ? 1032 : 9001)
        const message = (body && body.message) ||
          (res.statusCode === 413 ? '文件不能超过 10MB' : '上传失败')
        if ((res.statusCode === 401 || code === 2001 || code === 2002 || code === 2003)) app.clearLogin()
        reject({ code, message, httpStatus: res.statusCode })
      },
      fail(err) {
        reject({ code: 9001, message: '网络异常，请检查网络连接', httpStatus: 0, raw: err })
      }
    })
  })
}

module.exports = { request, get, post, put, patch, del, upload }
