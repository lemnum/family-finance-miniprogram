const test = require('node:test')
const assert = require('node:assert/strict')
const ledger = require('../utils/ledger.js')
const share = require('../utils/share.js')

test('ledger.roleText 角色文案', () => {
  assert.equal(ledger.roleText(null), '')
  assert.equal(ledger.roleText(undefined), '')
  assert.equal(ledger.roleText({ isOwner: true, myRoleCode: 'auditor' }), '创建者')
  assert.equal(ledger.roleText({ isOwner: false, myRoleCode: 'auditor' }), '审计者')
  assert.equal(ledger.roleText({ isOwner: false, myRoleCode: 'maintainer' }), '维护者')
  assert.equal(ledger.roleText({ isOwner: false }), '维护者')
})

test('ledger.statusText 与 isArchived', () => {
  assert.equal(ledger.statusText(null), '')
  assert.equal(ledger.statusText({ status: 'active' }), '正常')
  assert.equal(ledger.statusText({ status: 'archived' }), '已归档 · 只读')
  assert.equal(ledger.isArchived(null), false)
  assert.equal(ledger.isArchived({ status: 'active' }), false)
  assert.equal(ledger.isArchived({ status: 'archived' }), true)
})

test('ledger.row 列表展示行', () => {
  assert.equal(ledger.row(null, 'l1'), null)
  const r = ledger.row({
    id: 'l1', name: '温暖小家', status: 'active', isOwner: false,
    myRoleCode: 'auditor', memberCount: 3
  }, 'l1')
  assert.deepEqual(r, {
    id: 'l1',
    name: '温暖小家',
    initial: '温',
    status: 'active',
    archived: false,
    statusText: '正常',
    isOwner: false,
    roleText: '审计者',
    memberCount: 3,
    current: true
  })

  const archived = ledger.row({ id: 'l2', status: 'archived', isOwner: true }, 'l1')
  assert.equal(archived.archived, true)
  assert.equal(archived.statusText, '已归档 · 只读')
  assert.equal(archived.isOwner, true)
  assert.equal(archived.roleText, '创建者')
  assert.equal(archived.memberCount, 0)
  assert.equal(archived.current, false)

  const nameless = ledger.row({ id: 'l3' }, null)
  assert.equal(nameless.name, '')
  assert.equal(nameless.initial, '账')
  assert.equal(nameless.current, false)
  assert.equal(nameless.roleText, '维护者')
})

test('share.appShareMessage 固定指向登录页且不携带业务数据', () => {
  const msg = share.appShareMessage()
  assert.deepEqual(Object.keys(msg).sort(), ['path', 'title'])
  assert.equal(msg.path, '/pages/login/login')
  assert.ok(msg.title.length > 0)
  assert.equal(share.appShareMessage().title, msg.title)
  const raw = JSON.stringify(msg)
  assert.ok(!raw.includes('ledger'))
  assert.ok(!raw.includes('token'))
})
