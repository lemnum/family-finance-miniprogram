const test = require('node:test')
const assert = require('node:assert/strict')

const imp = require('../utils/import.js')

const TODAY = '2026-12-25'

const TARGET_A = {
  id: 'LA', name: '家庭账本', createdDate: '2026-01-01', isEntry: true,
  accounts: [
    { id: 'acc_cash', name: '零钱', tailNo: '' },
    { id: 'acc_bank', name: '招商银行', tailNo: '1234' }
  ],
  members: [{ userId: 'u1', name: '小明' }, { userId: 'u2', name: '小红' }],
  categories: {
    income: [{ id: 'ci1', name: '工资', path: '收入/工资', direction: 'income' }],
    expense: [
      { id: 'ce1', name: '外卖', path: '餐饮/外卖', direction: 'expense' },
      { id: 'ce2', name: '交通', path: '出行/交通', direction: 'expense' }
    ]
  }
}

const TARGET_B = {
  id: 'LB', name: '父母账本', createdDate: '2026-06-01', isEntry: false,
  accounts: [
    { id: 'b_cash', name: '现金', tailNo: '' },
    { id: 'b_bank', name: '招商银行', tailNo: '1234' }
  ],
  members: [{ userId: 'u2', name: '小红' }],
  categories: {
    income: [],
    expense: [{ id: 'b_ce1', name: '外卖', path: '吃喝/外卖', direction: 'expense' }]
  }
}

const TARGETS = [TARGET_A, TARGET_B]

function item(over) {
  return Object.assign({
    rowNo: 1, externalKey: 'no:1:o', externalNo: '1',
    date: '2026-12-20', amount: 3850,
    payMethod: '零钱', counterparty: '美团', goods: '外卖订单',
    ledgerId: 'LA', categoryId: 'ce1', categoryName: '餐饮/外卖',
    fromAccountId: 'acc_cash', toAccountId: null,
    ownerUserId: 'u1', ownerName: '小明', remark: '外卖订单', refundOfKey: null,
    action: 'expense', issues: [], flags: [], included: true
  }, over || {})
}

test('computeItem：按字段重算 issues 与 included', () => {
  const items = imp.normalizeItems([
    item(),
    item({ externalKey: 'no:2:o', categoryId: null }),
    item({ externalKey: 'no:3:o', fromAccountId: null, categoryId: 'nope' }),
    item({ externalKey: 'no:4:o', date: '2025-12-31' }),
    item({ externalKey: 'no:5:o', date: '2026-12-30' }),
    item({ externalKey: 'no:6:o', action: 'transfer', categoryId: null, toAccountId: 'acc_cash' }),
    item({ externalKey: 'no:7:o', action: 'refund', categoryId: null, refundOfKey: null }),
    item({ externalKey: 'no:8:o', action: 'skip' })
  ], TARGETS, TODAY)
  assert.equal(items[0].included, true)
  assert.deepEqual(items[1].issues, ['category'])
  assert.deepEqual(items[1].included, false)
  assert.deepEqual(items[2].issues.sort(), ['category', 'fromAccount'].sort())
  assert.deepEqual(items[3].issues, ['beforeLedger'])
  assert.deepEqual(items[4].issues, ['future'])
  assert.deepEqual(items[5].issues, ['toAccount'])
  assert.deepEqual(items[6].issues, ['refundUnmatched'])
  assert.equal(items[7].included, false)
  assert.equal(items[7].origAction, 'skip')
  assert.equal(items[0].origAction, 'expense')
})

test('summarize：只统计 included 的类型分布与金额', () => {
  const items = imp.normalizeItems([
    item(),
    item({ externalKey: 'k2', action: 'income', categoryId: 'ci1', fromAccountId: null, toAccountId: 'acc_cash', amount: 20000 }),
    item({ externalKey: 'k3', action: 'transfer', categoryId: null, fromAccountId: 'acc_bank', toAccountId: 'acc_cash', amount: 100000 }),
    item({ externalKey: 'k4', flags: ['duplicate'] }),
    item({ externalKey: 'k5', flags: ['prevSkipped'] }),
    item({ externalKey: 'k6', action: 'skip' }),
    item({ externalKey: 'k7', categoryId: null })
  ], TARGETS, TODAY)
  const s = imp.summarize(items)
  assert.equal(s.total, 7)
  assert.equal(s.included, 3)
  assert.equal(s.expenseCount, 1)
  assert.equal(s.incomeCount, 1)
  assert.equal(s.transferCount, 1)
  assert.equal(s.expenseTotal, 3850)
  assert.equal(s.incomeTotal, 20000)
  assert.equal(s.transferTotal, 100000)
  assert.equal(s.duplicate, 1)
  assert.equal(s.prevSkipped, 1)
  assert.equal(s.skip, 1)
  assert.equal(s.blocked, 1) // k8? only 第 7 条 categoryId null → issues ['category']
})

test('filterItems：scope / 支付方式 / 账本 / 归属人 / 类型 / 问题 / 关键词', () => {
  const items = imp.normalizeItems([
    item(),
    item({ externalKey: 'k2', payMethod: '招商银行(1234)', ledgerId: 'LB', categoryId: null, ownerUserId: null, counterparty: '滴滴' }),
    item({ externalKey: 'k3', flags: ['duplicate'], categoryId: null }),
    item({ externalKey: 'k4', flags: ['prevSkipped'], date: '2026-12-21' }),
    item({ externalKey: 'k5', action: 'skip' }),
    item({ externalKey: 'k6', action: 'income', categoryId: 'ci1', fromAccountId: null, toAccountId: 'acc_bank', payMethod: '' })
  ], TARGETS, TODAY)
  assert.equal(imp.filterItems(items, { scope: 'included' }).length, 2)
  assert.equal(imp.filterItems(items, { scope: 'blocked' }).length, 2)
  assert.equal(imp.filterItems(items, { scope: 'duplicate' }).length, 1)
  assert.equal(imp.filterItems(items, { scope: 'prevSkipped' }).length, 1)
  assert.equal(imp.filterItems(items, { scope: 'skipped' }).length, 1)
  assert.equal(imp.filterItems(items, { payMethod: '招商银行(1234)' }).length, 1)
  assert.equal(imp.filterItems(items, { payMethod: '' }).length, 1) // 仅 k6 未注明
  assert.equal(imp.filterItems(items, { ledgerId: 'LB' }).length, 1)
  assert.equal(imp.filterItems(items, { owner: '__public__' }).length, 1)
  assert.equal(imp.filterItems(items, { owner: 'u1' }).length, 5)
  assert.equal(imp.filterItems(items, { action: 'income' }).length, 1)
  assert.equal(imp.filterItems(items, { issue: 'category' }).length, 2)
  assert.equal(imp.filterItems(items, { keyword: '滴滴' }).length, 1)
  assert.equal(imp.filterItems(items, { keyword: '美团', ledgerId: 'LB' }).length, 0)
})

test('filterItems：日期范围过滤（含缺日期行）', () => {
  const items = imp.normalizeItems([
    item(), // 2026-12-20
    item({ externalKey: 'k2', date: '2026-11-30' }),
    item({ externalKey: 'k3', date: '2027-01-02' }),
    item({ externalKey: 'k4', date: null }) // 缺日期 → date issue，设了日期条件时不命中
  ], TARGETS, TODAY)
  assert.equal(imp.filterItems(items, {}).length, 4)
  assert.equal(imp.filterItems(items, { dateFrom: '2026-12-01' }).length, 2) // 12-20 与 2027-01-02
  assert.equal(imp.filterItems(items, { dateTo: '2026-12-20' }).length, 2) // 11-30 与边界 12-20
  assert.equal(imp.filterItems(items, { dateFrom: '2026-12-01', dateTo: '2026-12-31' }).length, 1)
  assert.equal(imp.filterItems(items, { dateFrom: '2027-01-01' }).length, 1)
  assert.equal(imp.filterItems(items, { dateFrom: '2026-12-01', dateTo: '2026-12-31', action: 'expense' }).length, 1)

  const chips = imp.activeChips({ dateFrom: '2026-01-01', dateTo: '2026-01-31' }, TARGETS)
  assert.deepEqual(chips.map((c) => c.key), ['dateFrom', 'dateTo'])
  assert.equal(chips[0].label, '日期：2026-01-01 起')
  assert.equal(chips[1].label, '日期：2026-01-31 止')
})

test('activeChips 与 ownerIndex / 选项列表', () => {
  const chips = imp.activeChips({
    payMethod: '', ledgerId: 'LB', owner: '__public__', action: 'transfer', issue: 'category', keyword: ' 美团 '
  }, TARGETS)
  assert.deepEqual(chips.map((c) => c.key), ['payMethod', 'ledgerId', 'owner', 'action', 'issue', 'keyword'])
  assert.equal(chips[0].label, '支付方式：未注明')
  assert.equal(chips[1].label, '账本：父母账本')

  const cats = imp.categoryOptions(TARGET_A, 'expense')
  assert.deepEqual(cats.map((c) => c.id), ['', 'ce1', 'ce2'])
  assert.equal(cats[2].label, '出行/交通')
  const accs = imp.accountOptions(TARGET_A)
  assert.equal(accs[2].label, '招商银行(1234)')
  const owners = imp.ownerOptions(TARGET_A)
  assert.deepEqual(owners.map((o) => o.id), ['__public__', 'u1', 'u2'])
  assert.equal(imp.ownerIndex(owners, 'u2'), 2)
  assert.equal(imp.ownerIndex(owners, 'nobody'), 0)
  assert.equal(imp.indexOfId(accs, 'acc_bank'), 2)
  assert.equal(imp.indexOfId(accs, 'missing'), 0)
})

test('mapPayMethod：只改动该支付方式下未被手动改过的行', () => {
  const items = imp.normalizeItems([
    item({ externalKey: 'a', payMethod: '招商银行(1234)', fromAccountId: null }),
    item({ externalKey: 'b', payMethod: '招商银行(1234)', fromAccountId: 'acc_bank' }),
    item({ externalKey: 'c', payMethod: '招商银行(1234)', fromAccountId: 'acc_cash' }), // 手动改过
    item({ externalKey: 'd', payMethod: '零钱' }),
    item({ externalKey: 'e', payMethod: '招商银行(1234)', action: 'income', fromAccountId: null, toAccountId: null, categoryId: 'ci1' }),
    item({ externalKey: 'f', payMethod: '招商银行(1234)', action: 'refund', categoryId: null, refundOfKey: 'a' })
  ], TARGETS, TODAY)
  const next = imp.mapPayMethod(items, '招商银行(1234)', 'acc_bank', null, TARGETS, TODAY)
  assert.equal(next[0].fromAccountId, 'acc_bank')
  assert.equal(next[1].fromAccountId, 'acc_bank')
  assert.equal(next[2].fromAccountId, 'acc_cash')
  assert.equal(next[3].fromAccountId, 'acc_cash')
  assert.equal(next[4].toAccountId, 'acc_bank')
  assert.equal(next[4].included, true)
  assert.equal(next[5].toAccountId, null)
  // 不修改入参
  assert.equal(items[0].fromAccountId, null)
})

test('setInclude：恢复 prevSkipped / 取消入账；duplicate 不可恢复', () => {
  const items = imp.normalizeItems([
    item({ externalKey: 'a', flags: ['prevSkipped'] }),
    item({ externalKey: 'b', action: 'skip', origAction: 'expense' }),
    item({ externalKey: 'c', flags: ['duplicate'] }),
    item({ externalKey: 'd', action: 'skip', categoryId: null })
  ], TARGETS, TODAY)
  const next = imp.setInclude(items, ['a', 'b', 'c', 'd'], true, TARGETS, TODAY)
  assert.equal(next[0].included, true)
  assert.deepEqual(next[0].flags, [])
  assert.equal(next[1].action, 'expense')
  assert.equal(next[1].included, true)
  assert.equal(next[2].included, false)
  assert.deepEqual(next[2].flags, ['duplicate'])
  assert.equal(next[3].action, 'skip') // issues 未解决 → 即使恢复也仍不入账
  assert.equal(next[3].included, false)

  const off = imp.setInclude(next, new Set(['a', 'b']), false, TARGETS, TODAY)
  assert.equal(off[0].action, 'skip')
  assert.equal(off[0].included, false)
  assert.equal(off[1].action, 'skip')
})

test('changeLedger：同名重映射类别/账户，归属人不在目标账本转公共，重算日期问题', () => {
  const items = imp.normalizeItems([
    item({ externalKey: 'a', ownerUserId: 'u1', ownerName: '小明', flags: ['prevSkipped'] }),
    item({ externalKey: 'b', date: '2026-03-01', categoryId: 'ce2', fromAccountId: 'acc_cash' }), // B 创建于 2026-06-01
    item({ externalKey: 'c', ownerUserId: 'u2', ownerName: '小红', categoryId: 'ce1', fromAccountId: 'acc_bank' }),
    item({ externalKey: 'd', action: 'refund', categoryId: null, refundOfKey: 'a', toAccountId: 'acc_bank' })
  ], TARGETS, TODAY)
  const next = imp.changeLedger(items, ['a', 'b', 'c', 'd'], 'LB', TARGETS, TODAY)
  // a：类别 外卖（路径不同但同名）→ B 的外卖；账户 零钱 无同名 → null；u1 非 B 成员 → 公共
  assert.equal(next[0].ledgerId, 'LB')
  assert.equal(next[0].categoryId, 'b_ce1')
  assert.equal(next[0].fromAccountId, null)
  assert.equal(next[0].ownerUserId, null)
  assert.equal(next[0].included, false)
  assert.deepEqual(next[0].issues, ['fromAccount'])
  assert.deepEqual(next[0].flags, [])
  // b：早于 LB 创建日 → beforeLedger
  assert.deepEqual(next[1].issues.sort(), ['beforeLedger', 'category', 'fromAccount'].sort())
  // c：招商银行 同名映射；u2 是 B 成员保留
  assert.equal(next[2].fromAccountId, 'b_bank')
  assert.equal(next[2].ownerUserId, 'u2')
  assert.equal(next[2].categoryId, 'b_ce1')
  assert.equal(next[2].included, true)
  // d：退款不要求类别；toAccount 同名映射
  assert.equal(next[3].categoryId, null)
  assert.equal(next[3].toAccountId, 'b_bank')
  assert.equal(next[3].included, true)
})

test('batchSetOwner / batchSetCategory / batchSetAccount：跨账本按名重映射', () => {
  const items = imp.normalizeItems([
    item({ externalKey: 'a' }),
    item({ externalKey: 'b', ledgerId: 'LB', categoryId: 'b_ce1', fromAccountId: 'b_cash', ownerUserId: 'u2' }),
    item({ externalKey: 'c', action: 'income', categoryId: 'ci1', fromAccountId: null, toAccountId: 'acc_cash' })
  ], TARGETS, TODAY)
  const own = imp.batchSetOwner(items, ['a', 'b'], 'u2', '小红', TARGETS, TODAY)
  assert.equal(own[0].ownerUserId, 'u2')
  assert.equal(own[0].ownerName, '小红')
  const pub = imp.batchSetOwner(items, ['a'], null, null, TARGETS, TODAY)
  assert.equal(pub[0].ownerUserId, null)
  assert.equal(pub[0].ownerName, null)

  const cat = imp.batchSetCategory(items, ['a', 'b', 'c'], { ledgerId: 'LA', categoryId: 'ce1' }, TARGETS, TODAY)
  assert.equal(cat[0].categoryId, 'ce1')
  assert.equal(cat[1].categoryId, 'b_ce1') // 同名映射
  assert.equal(cat[2].categoryId, 'ce1') // 收入行也会被设成支出类别 → 方向不符 issue
  assert.ok(cat[2].issues.includes('category'))

  const acc = imp.batchSetAccount(items, ['a', 'b'], 'fromAccountId', { ledgerId: 'LA', accountId: 'acc_bank' }, TARGETS, TODAY)
  assert.equal(acc[0].fromAccountId, 'acc_bank')
  assert.equal(acc[1].fromAccountId, 'b_bank') // 同名映射
})

test('buildRemember / buildCommitPayload：未 included 的行以 skip 提交', () => {
  const items = imp.normalizeItems([
    item(),
    item({ externalKey: 'k2', categoryId: null }),
    item({ externalKey: 'k3', action: 'refund', categoryId: null, refundOfKey: 'no:1:o', amount: 1000 })
  ], TARGETS, TODAY)
  const remember = imp.buildRemember({
    '招商银行(1234)': { accountId: 'acc_bank', remember: true },
    '零钱': { accountId: 'acc_cash', remember: false },
    '零钱通': { accountId: 'acc_cash', remember: true, scope: 'private' },
    '': { accountId: 'acc_cash', remember: true }
  }, 'LA')
  assert.deepEqual(remember, [
    { ledgerId: 'LA', ruleType: 'account', matchField: 'pay_method', matchKey: '招商银行(1234)', targetId: 'acc_bank', scope: 'shared' },
    { ledgerId: 'LA', ruleType: 'account', matchField: 'pay_method', matchKey: '零钱通', targetId: 'acc_cash', scope: 'private' }
  ])
  const body = imp.buildCommitPayload('wechat', 'bill.csv', items, remember)
  assert.equal(body.source, 'wechat')
  assert.equal(body.fileName, 'bill.csv')
  assert.equal(body.items.length, 3)
  assert.equal(body.items[0].action, 'expense')
  assert.equal(body.items[0].amount, 3850)
  assert.equal(body.items[1].action, 'skip')
  assert.equal(body.items[2].action, 'refund')
  assert.equal(body.items[2].refundOfKey, 'no:1:o')
  assert.equal(body.remember.length, 2)
  assert.deepEqual(body.remember.map((r) => r.scope), ['shared', 'private'])
  const noRemember = imp.buildCommitPayload('alipay', null, items, [])
  assert.equal(noRemember.remember, undefined)
  assert.equal(noRemember.fileName, null)
})

test('ruleSkip：规则跳过可改回入账，重新跳过不保留规则标签', () => {
  const items = imp.normalizeItems([
    item({ externalKey: 'r1', action: 'skip', origAction: 'expense', flags: ['ruleSkip'] }),
    item({ externalKey: 'r2', action: 'skip', origAction: 'expense', flags: ['ruleSkip'], categoryId: null })
  ], TARGETS, TODAY)
  assert.equal(items[0].action, 'skip')
  assert.equal(items[0].included, false)
  assert.deepEqual(items[0].flags, ['ruleSkip'])
  assert.deepEqual(items[0].issues, []) // 规则跳过不显示缺类别等拦截问题
  assert.deepEqual(items[1].issues, [])
  assert.deepEqual(imp.viewRows(items, TARGETS, 'LA')[0].flagLabels, ['规则跳过'])

  // 改回入账：恢复 origAction，规则标签隐藏；缺类别的行仍被拦截
  const restored = imp.setInclude(items, ['r1', 'r2'], true, TARGETS, TODAY)
  assert.equal(restored[0].action, 'expense')
  assert.equal(restored[0].included, true)
  assert.deepEqual(restored[0].flags, [])
  assert.equal(restored[1].action, 'expense')
  assert.deepEqual(restored[1].issues, ['category'])
  assert.equal(restored[1].included, false)

  // 再次手动设为跳过：不带规则标签
  const again = imp.setInclude(restored, ['r1'], false, TARGETS, TODAY)
  assert.equal(again[0].action, 'skip')
  assert.equal(again[0].included, false)
  assert.deepEqual(again[0].flags, [])
})

test('buildRemember / selectedPayMethods：跳过规则不带 targetId，支付方式去重且忽略空值', () => {
  const remember = imp.buildRemember({
    '招商银行(1234)': { accountId: 'acc_bank', remember: true }
  }, 'LA', [
    { key: '零钱', scope: 'shared' },
    { key: ' 零钱 ', scope: 'private' },
    { key: '', scope: 'shared' },
    { key: '花呗(9999)' }
  ])
  assert.deepEqual(remember, [
    { ledgerId: 'LA', ruleType: 'account', matchField: 'pay_method', matchKey: '招商银行(1234)', targetId: 'acc_bank', scope: 'shared' },
    { ledgerId: 'LA', ruleType: 'skip', matchField: 'pay_method', matchKey: '零钱', scope: 'shared' },
    { ledgerId: 'LA', ruleType: 'skip', matchField: 'pay_method', matchKey: '花呗(9999)', scope: 'shared' }
  ])
  const body = imp.buildCommitPayload('wechat', 'bill.csv', imp.normalizeItems([item()], TARGETS, TODAY), remember)
  assert.equal(body.remember.length, 3)
  assert.equal(body.remember[1].ruleType, 'skip')
  assert.equal('targetId' in body.remember[1], false)

  const picked = imp.selectedPayMethods([
    item({ externalKey: 'a', payMethod: '零钱' }),
    item({ externalKey: 'b', payMethod: ' 零钱 ' }),
    item({ externalKey: 'c', payMethod: '招商银行(1234)' }),
    item({ externalKey: 'd', payMethod: '' }),
    item({ externalKey: 'e', payMethod: '花呗(9999)' })
  ], new Set(['a', 'b', 'c', 'd']))
  assert.deepEqual(picked, ['零钱', '招商银行(1234)'])
})

test('viewRows：展示文本与状态', () => {
  const items = imp.normalizeItems([
    item(),
    item({ externalKey: 'k2', action: 'transfer', categoryId: null, fromAccountId: 'acc_bank', toAccountId: 'acc_cash', amount: 100000, payMethod: '招商银行(1234)' }),
    item({ externalKey: 'k3', ledgerId: 'LB', payMethod: '招商银行(1234)', categoryId: 'b_ce1', fromAccountId: null, ownerUserId: null, flags: ['duplicate'] })
  ], TARGETS, TODAY)
  const rows = imp.viewRows(items, TARGETS, 'LA')
  assert.equal(rows[0].amountText, '-38.50')
  assert.equal(rows[0].accountText, '零钱')
  assert.equal(rows[0].categoryText, '餐饮/外卖')
  assert.equal(rows[0].ownerText, '小明')
  assert.equal(rows[0].showLedger, false)
  assert.equal(rows[1].amountText, '1000.00')
  assert.equal(rows[1].accountText, '招商银行 → 零钱')
  assert.equal(rows[1].stateClass, 'move')
  assert.equal(rows[2].showLedger, true)
  assert.equal(rows[2].ledgerName, '父母账本')
  assert.equal(rows[2].ownerText, '公共')
  assert.deepEqual(rows[2].issueLabels, ['缺转出账户'])
  assert.deepEqual(rows[2].flagLabels, ['已入账/重复'])
  assert.equal(rows[2].stateClass, 'dup')
})

test('upload：multipart 上传解包、错误映射与 importPreview 表单字段', async () => {
  const calls = []
  let cleared = 0
  let reply = { statusCode: 200, data: JSON.stringify({ code: 0, message: 'ok', data: { entryLedgerId: 'LA', items: [] } }) }
  globalThis.getApp = () => ({
    globalData: { apiBase: 'https://api.example.com', token: 'T1' },
    clearLogin: () => { cleared += 1 }
  })
  globalThis.wx = {
    getStorageSync: () => '',
    uploadFile: (opt) => { calls.push(opt); opt.success(reply) }
  }
  const http = require('../utils/request.js')
  const api = require('../utils/api.js')

  const data = await api.importPreview('LA', { filePath: 'wxfile://tmp/bill.zip', source: 'wechat', password: '123456' })
  assert.equal(data.entryLedgerId, 'LA')
  assert.equal(calls[0].url, 'https://api.example.com/api/ledgers/LA/imports/preview')
  assert.equal(calls[0].name, 'file')
  assert.equal(calls[0].filePath, 'wxfile://tmp/bill.zip')
  assert.deepEqual(calls[0].formData, { source: 'wechat', password: '123456' })
  assert.equal(calls[0].header.Authorization, 'Bearer T1')

  // 密码为空不上送 password 字段
  reply = { statusCode: 200, data: { code: 0, message: 'ok', data: null } }
  await api.importPreview('LA', { filePath: 'wxfile://tmp/bill.csv', source: 'alipay', password: '' })
  assert.deepEqual(calls[1].formData, { source: 'alipay' })

  // 业务错误（1032 等）原样 reject，不清登录态
  reply = { statusCode: 400, data: JSON.stringify({ code: 1032, message: '解压密码不正确或压缩包已损坏', data: null }) }
  await assert.rejects(api.importPreview('LA', { filePath: 'f.zip', source: 'wechat' }), (e) => {
    assert.equal(e.code, 1032)
    assert.equal(e.message, '解压密码不正确或压缩包已损坏')
    assert.equal(e.httpStatus, 400)
    return true
  })
  assert.equal(cleared, 0)

  // 413 无 JSON 壳 → 1032
  reply = { statusCode: 413, data: 'Request Entity Too Large' }
  await assert.rejects(http.upload('/api/ledgers/LA/imports/preview', 'f.zip', {}), (e) => {
    assert.equal(e.code, 1032)
    assert.equal(e.httpStatus, 413)
    return true
  })

  // 401 → 清登录态
  reply = { statusCode: 401, data: JSON.stringify({ code: 2001, message: '未登录', data: null }) }
  await assert.rejects(http.upload('/api/ledgers/LA/imports/preview', 'f.zip', {}), (e) => e.code === 2001)
  assert.equal(cleared, 1)

  // 其余导入接口走 JSON
  calls.length = 0
  globalThis.wx.request = (opt) => { calls.push(opt); opt.success({ statusCode: 200, data: { code: 0, message: 'ok', data: {} } }) }
  await api.commitImport('LA', { source: 'wechat', items: [] })
  assert.equal(calls[0].url, 'https://api.example.com/api/ledgers/LA/imports')
  assert.equal(calls[0].method, 'POST')
  await api.importRules('LA')
  assert.equal(calls[1].url, 'https://api.example.com/api/ledgers/LA/import-rules')
  assert.equal(calls[1].method, 'GET')
  await api.saveImportRule('LA', { ruleType: 'account' })
  assert.equal(calls[2].method, 'POST')
  await api.deleteImportRule('LA', 'r1')
  assert.equal(calls[3].method, 'DELETE')
  assert.equal(calls[3].url, 'https://api.example.com/api/ledgers/LA/import-rules/r1')
})
