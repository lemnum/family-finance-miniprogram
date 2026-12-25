const test = require('node:test')
const assert = require('node:assert/strict')

let requests = []
let storage = {}
let cleared = 0
let responder = null
let appData = { apiBase: 'https://api.example.com', token: 'T1' }

globalThis.getApp = () => ({
  globalData: appData,
  clearLogin: () => { cleared += 1 }
})
globalThis.wx = {
  getStorageSync: (k) => storage[k] || '',
  request: (opt) => {
    requests.push(opt)
    if (responder) responder(opt)
  }
}

const http = require('../utils/request.js')
const api = require('../utils/api.js')

function reset() {
  requests = []
  storage = {}
  cleared = 0
  responder = null
  appData = { apiBase: 'https://api.example.com', token: 'T1' }
}

function reply(statusCode, data) {
  responder = (opt) => opt.success({ statusCode, data })
}

function networkFail(err) {
  responder = (opt) => opt.fail(err)
}

test('get 拼装查询串并解包响应壳', async () => {
  reset()
  reply(200, { code: 0, message: 'ok', data: { id: 'u1' } })
  const data = await http.get('/api/me', { a: 1, b: null, c: '', d: 'x y', e: undefined })
  assert.deepEqual(data, { id: 'u1' })
  assert.equal(requests.length, 1)
  const req = requests[0]
  assert.equal(req.url, 'https://api.example.com/api/me?a=1&d=x%20y')
  assert.equal(req.method, 'GET')
  assert.equal(req.data, undefined)
  assert.equal(req.header['Content-Type'], 'application/json')
  assert.equal(req.header.Authorization, 'Bearer T1')
})

test('无参数时不追加问号；token 可回退本地存储；auth:false 不带 Authorization', async () => {
  reset()
  reply(200, { code: 0, data: null })
  await http.get('/api/health')
  assert.equal(requests[0].url, 'https://api.example.com/api/health')

  reset()
  appData = { apiBase: 'https://api.example.com', token: '' }
  storage.token = 'S9'
  reply(200, { code: 0, data: {} })
  await http.get('/api/me')
  assert.equal(requests[0].header.Authorization, 'Bearer S9')

  reset()
  appData = { apiBase: '', token: '' }
  reply(200, { code: 0, data: {} })
  await http.get('/api/me')
  assert.equal(requests[0].url, '/api/me')
  assert.equal(requests[0].header.Authorization, undefined)

  reset()
  reply(200, { code: 0, data: {} })
  await http.request({ url: '/api/auth/captcha', method: 'GET', auth: false })
  assert.equal(requests[0].header.Authorization, undefined)
})

test('业务错误直接 reject，不清理登录态', async () => {
  reset()
  reply(200, { code: 1001, message: '参数错误', data: null })
  await assert.rejects(http.post('/api/ledgers', { name: '' }), (e) => {
    assert.deepEqual(e, { code: 1001, message: '参数错误', httpStatus: 200 })
    return true
  })
  assert.equal(cleared, 0)
})

test('HTTP 2xx 但 code 非 0 也按失败处理', async () => {
  reset()
  reply(200, { code: 3007, message: '无权限' })
  await assert.rejects(http.get('/api/admin/overview'), (e) => {
    assert.equal(e.code, 3007)
    assert.equal(e.message, '无权限')
    assert.equal(e.httpStatus, 200)
    return true
  })
  assert.equal(cleared, 0)
})

test('401/2001/2002/2003 触发清理登录态，auth:false 不触发', async () => {
  reset()
  reply(401, { code: 2001, message: '未登录' })
  await assert.rejects(http.get('/api/me'), (e) => e.code === 2001 && e.httpStatus === 401)
  assert.equal(cleared, 1)

  reset()
  reply(400, { code: 2002, message: '令牌无效' })
  await assert.rejects(http.get('/api/me'), (e) => e.code === 2002)
  assert.equal(cleared, 1)

  reset()
  reply(403, { code: 2003, message: '令牌版本过期' })
  await assert.rejects(http.get('/api/me'), (e) => e.code === 2003)
  assert.equal(cleared, 1)

  reset()
  reply(401, { code: 2001, message: '未登录' })
  await assert.rejects(http.request({ url: '/api/auth/login/silent', method: 'POST', auth: false, data: { code: 'x' } }))
  assert.equal(cleared, 0)
})

test('网络失败与非法响应体兜底为 9001', async () => {
  reset()
  networkFail({ errMsg: 'request:fail timeout' })
  await assert.rejects(http.get('/api/health'), (e) => {
    assert.equal(e.code, 9001)
    assert.equal(e.message, '网络异常，请检查网络连接')
    assert.equal(e.httpStatus, 0)
    assert.deepEqual(e.raw, { errMsg: 'request:fail timeout' })
    return true
  })

  reset()
  reply(500, 'gateway error')
  await assert.rejects(http.get('/api/health'), (e) => {
    assert.equal(e.code, 9001)
    assert.equal(e.message, '请求失败')
    assert.equal(e.httpStatus, 500)
    return true
  })

  reset()
  reply(200, 'not json')
  await assert.rejects(http.get('/api/health'), (e) => {
    assert.equal(e.code, 9001)
    assert.equal(e.message, '请求失败')
    return true
  })

  reset()
  reply(500, { code: 0, message: 'ok' })
  await assert.rejects(http.get('/api/health'), (e) => {
    assert.equal(e.code, 0)
    assert.equal(e.httpStatus, 500)
    return true
  })
})

test('post/put/patch/del 方法与默认请求体', async () => {
  reset()
  reply(200, { code: 0, data: {} })
  await http.post('/api/ledgers')
  assert.equal(requests[0].method, 'POST')
  assert.deepEqual(requests[0].data, {})

  await http.put('/api/me/prefs', { openReversalChainOnTap: true })
  assert.equal(requests[1].method, 'PUT')
  assert.deepEqual(requests[1].data, { openReversalChainOnTap: true })

  await http.patch('/api/me')
  assert.equal(requests[2].method, 'PATCH')
  assert.deepEqual(requests[2].data, {})

  await http.del('/api/ledgers/l1/tags/t1')
  assert.equal(requests[3].method, 'DELETE')
  assert.deepEqual(requests[3].data, {})
})

test('api.js 暴露与后端文档一致的 103 个接口', () => {
  assert.equal(Object.keys(api).length, 103)
})

test('api.js 方法与请求封装约定', async () => {
  reset()
  reply(200, { code: 0, data: {} })

  await api.captcha()
  assert.equal(requests[0].url, 'https://api.example.com/api/auth/captcha')
  assert.equal(requests[0].method, 'GET')
  assert.equal(requests[0].header.Authorization, undefined)

  await api.loginPassword('alice', 'pw')
  assert.equal(requests[1].url, 'https://api.example.com/api/auth/login/password')
  assert.equal(requests[1].method, 'POST')
  assert.deepEqual(requests[1].data, { username: 'alice', password: 'pw' })
  assert.equal(requests[1].header.Authorization, undefined)

  await api.loginPassword('alice', 'pw', 'tk1')
  assert.deepEqual(requests[2].data, { username: 'alice', password: 'pw', ticket: 'tk1' })

  await api.loginSilent('dev:abc')
  assert.deepEqual(requests[3].data, { code: 'dev:abc' })

  await api.me()
  assert.equal(requests[4].url, 'https://api.example.com/api/me')
  assert.equal(requests[4].header.Authorization, 'Bearer T1')

  await api.statsTrend('l1', { granularity: 'month', month: '2026-12' })
  assert.equal(requests[5].url,
    'https://api.example.com/api/ledgers/l1/stats/trend?granularity=month&month=2026-12')

  await api.statsByOwner('l1', { dateFrom: '2026-12-01', dateTo: '2026-12-31' })
  assert.equal(requests[6].url,
    'https://api.example.com/api/ledgers/l1/stats/by-owner?dateFrom=2026-12-01&dateTo=2026-12-31')

  await api.members('l1', undefined)
  assert.equal(requests[7].url, 'https://api.example.com/api/ledgers/l1/members')

  await api.ledgerInvitesOf('l1', 'pending')
  assert.equal(requests[8].url, 'https://api.example.com/api/ledgers/l1/invites?status=pending')

  await api.budgets('l1', 'month', '2026-12')
  assert.equal(requests[9].url,
    'https://api.example.com/api/ledgers/l1/budgets?periodType=month&periodKey=2026-12')

  await api.categories('l1', 1)
  assert.equal(requests[10].url, 'https://api.example.com/api/ledgers/l1/categories?includeDisabled=1')

  await api.putUserCapabilities('u1', [{ capCode: 'max_ledgers', capValue: -1 }])
  assert.equal(requests[11].method, 'PUT')
  assert.equal(requests[11].url, 'https://api.example.com/api/admin/users/u1/capabilities')
  assert.deepEqual(requests[11].data, { items: [{ capCode: 'max_ledgers', capValue: -1 }] })

  await api.putRolePermission('l1', 'auditor', 'plan.write', false)
  assert.equal(requests[12].method, 'PUT')
  assert.equal(requests[12].url,
    'https://api.example.com/api/ledgers/l1/roles/auditor/permissions/plan.write')
  assert.deepEqual(requests[12].data, { allow: 0 })

  await api.putRoleTemplatePerm('maintainer', 'record.write', true)
  assert.equal(requests[13].url,
    'https://api.example.com/api/admin/ledger-role-templates/maintainer/permissions/record.write')
  assert.deepEqual(requests[13].data, { allow: 1 })

  await api.putBudgets('l1', { periodType: 'month', periodKey: '2026-12', items: [] })
  assert.equal(requests[14].method, 'PUT')
  assert.equal(requests[14].url, 'https://api.example.com/api/ledgers/l1/budgets')

  await api.putPassword({ oldPassword: 'a', newPassword: 'b' })
  assert.equal(requests[15].url, 'https://api.example.com/api/me/password')

  await api.putPrefs({ openReversalChainOnTap: true })
  assert.equal(requests[16].url, 'https://api.example.com/api/me/prefs')

  await api.verifyChain('l1', 5)
  assert.equal(requests[17].method, 'POST')
  assert.equal(requests[17].url, 'https://api.example.com/api/ledgers/l1/audit/verify')
  assert.deepEqual(requests[17].data, { fromSeq: 5 })

  await api.acceptLedgerInvite('inv1')
  assert.equal(requests[18].url, 'https://api.example.com/api/me/ledger-invites/inv1/accept')
  assert.deepEqual(requests[18].data, {})

  await api.deleteTag('l1', 't1')
  assert.equal(requests[19].method, 'DELETE')
  assert.equal(requests[19].url, 'https://api.example.com/api/ledgers/l1/tags/t1')

  await api.createTag('l1', { name: '孩子' })
  assert.equal(requests[20].url, 'https://api.example.com/api/ledgers/l1/tags')
  assert.deepEqual(requests[20].data, { name: '孩子' })

  await api.accountOpening('l1', 'a1', { amount: 10000, businessDate: '2026-12-01' })
  assert.equal(requests[21].url, 'https://api.example.com/api/ledgers/l1/accounts/a1/opening')

  await api.extractAsset('l1', 'as1', { amount: 500 })
  assert.equal(requests[22].url, 'https://api.example.com/api/ledgers/l1/assets/as1/extract')

  await api.adminUsers({ page: 1, pageSize: 20 })
  assert.equal(requests[23].url, 'https://api.example.com/api/admin/users?page=1&pageSize=20')

  await api.confirmPending('l1', 'p1')
  assert.equal(requests[24].url, 'https://api.example.com/api/ledgers/l1/pendings/p1/confirm')
  assert.deepEqual(requests[24].data, {})
})
