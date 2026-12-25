const test = require('node:test')
const assert = require('node:assert/strict')
const f = require('../utils/format.js')

test('金额换算：分→元与元→分', () => {
  assert.equal(f.fenToYuan(12345), '123.45')
  assert.equal(f.fenToYuan(0), '0.00')
  assert.equal(f.fenToYuan(undefined), '0.00')
  assert.equal(f.fenToYuan(null), '0.00')
  assert.equal(f.fenToYuan(-5), '-0.05')

  assert.equal(f.yuanToFen('12.34'), 1234)
  assert.equal(f.yuanToFen('12.3'), 1230)
  assert.equal(f.yuanToFen('12'), 1200)
  assert.equal(f.yuanToFen('0.01'), 1)
  assert.equal(f.yuanToFen('-12.34'), -1234)
  assert.equal(f.yuanToFen(' 12.34 '), 1234)

  for (const bad of ['', null, undefined, 'abc', '12.', '.5', '1.234', '1,000', '+1']) {
    assert.ok(Number.isNaN(f.yuanToFen(bad)), 'expect NaN for ' + JSON.stringify(bad))
  }
})

test('positiveFen 仅接受正数', () => {
  assert.equal(f.positiveFen('0.01'), 1)
  assert.equal(f.positiveFen('100'), 10000)
  assert.ok(Number.isNaN(f.positiveFen('0')))
  assert.ok(Number.isNaN(f.positiveFen('-1')))
  assert.ok(Number.isNaN(f.positiveFen('abc')))
  assert.ok(Number.isNaN(f.positiveFen('')))
})

test('千分位与人民币符号', () => {
  assert.equal(f.money(1234567), '12,345.67')
  assert.equal(f.money(100000), '1,000.00')
  assert.equal(f.money(999), '9.99')
  assert.equal(f.money(5), '0.05')
  assert.equal(f.money(0), '0.00')
  assert.equal(f.money(undefined), '0.00')
  assert.equal(f.money(-123456), '-1,234.56')

  assert.equal(f.yuan(12345), '¥123.45')
  assert.equal(f.yuan(0), '¥0.00')
  assert.equal(f.yuan(-12345), '-¥123.45')
  assert.equal(f.yuan(-5), '-¥0.05')
})

test('pad2 与今天/本月/今年', () => {
  assert.equal(f.pad2(3), '03')
  assert.equal(f.pad2(0), '00')
  assert.equal(f.pad2(12), '12')

  const now = new Date()
  const y = String(now.getFullYear())
  const ym = y + '-' + String(now.getMonth() + 1).padStart(2, '0')
  assert.match(f.today(), /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(f.today().startsWith(ym + '-'))
  assert.equal(f.currentMonth(), ym)
  assert.equal(f.currentYear(), y)
})

test('formatTime 时间格式化', () => {
  assert.equal(f.formatTime(0), '')
  assert.equal(f.formatTime(null), '')
  assert.equal(f.formatTime(undefined), '')
  const ms = new Date(2026, 0, 5, 9, 7).getTime()
  assert.equal(f.formatTime(ms), '2026-01-05 09:07')
  const ms2 = new Date(2026, 11, 25, 23, 59).getTime()
  assert.equal(f.formatTime(ms2), '2026-12-25 23:59')
})

test('枚举文案：动作名与对象类型名', () => {
  assert.equal(f.actionLabel('member.invite'), '邀请成员')
  assert.equal(f.actionLabel('user.rename'), '修改用户名')
  assert.equal(f.actionLabel('unknown.action'), 'unknown.action')
  assert.equal(f.actionLabel(''), '')
  assert.equal(f.actionLabel(null), '')

  assert.equal(f.targetTypeLabel('ledger_member'), '成员')
  assert.equal(f.targetTypeLabel('ledger_role_permission'), '角色权限')
  assert.equal(f.targetTypeLabel('x'), 'x')
  assert.equal(f.targetTypeLabel(undefined), '')

  assert.equal(f.TYPE_LABEL.refund, '退款')
  assert.equal(f.DIRECTION_LABEL.expense, '支出')
  assert.equal(f.PERIOD_LABEL.quarter, '季')
  assert.equal(f.PLAN_STATUS_LABEL.paused, '已暂停')
  assert.equal(f.PENDING_STATUS_LABEL.skipped, '已跳过')
  assert.equal(f.ASSET_STATUS_LABEL.matured, '已到期')
  assert.equal(f.ACCOUNT_TYPE_LABEL.third_party, '第三方支付')
  assert.equal(f.ASSET_TYPE_LABEL.property, '不动产')
  assert.equal(f.LIABILITY_TYPE_LABEL.car_loan, '车贷')
  assert.equal(f.LEDGER_PERM_LABEL['budget.write'], '预算')
})

test('toastError 使用错误消息并兜底', () => {
  const calls = []
  globalThis.wx = { showToast: (o) => calls.push(o) }
  f.toastError({ message: '余额不足' })
  f.toastError(null)
  f.toastError({})
  assert.equal(calls.length, 3)
  assert.equal(calls[0].title, '余额不足')
  assert.equal(calls[0].icon, 'none')
  assert.equal(calls[0].duration, 2200)
  assert.equal(calls[1].title, '操作失败')
  assert.equal(calls[2].title, '操作失败')
})

test('confirmThen 仅在确认时回调', () => {
  let captured = null
  globalThis.wx = { showModal: (o) => { captured = o; o.success({ confirm: true }) } }
  let okCalled = 0
  f.confirmThen('删除', '确认删除？', () => { okCalled += 1 })
  assert.equal(captured.title, '删除')
  assert.equal(captured.content, '确认删除？')
  assert.equal(okCalled, 1)

  globalThis.wx = { showModal: (o) => o.success({ confirm: false }) }
  f.confirmThen('删除', '确认删除？', () => { okCalled += 1 })
  assert.equal(okCalled, 1)
})

test('flattenLeaves 只输出叶子并拼接路径', () => {
  const tree = [
    {
      id: 'p1', name: '餐饮', direction: 'expense', status: 'active',
      children: [
        { id: 'c1', name: '午餐', direction: 'expense' },
        { id: 'c2', name: '晚餐', direction: 'expense', status: 'disabled' }
      ]
    },
    { id: 'p2', name: '工资', direction: 'income', status: 'active' }
  ]
  const leaves = f.flattenLeaves(tree)
  assert.deepEqual(leaves.map((x) => x.id), ['c1', 'c2', 'p2'])
  assert.deepEqual(leaves.map((x) => x.label), ['餐饮/午餐', '餐饮/晚餐', '工资'])
  assert.equal(leaves[0].status, 'active')
  assert.equal(leaves[1].status, 'disabled')
  assert.deepEqual(f.flattenLeaves(null), [])
  assert.deepEqual(f.flattenLeaves([]), [])
})

test('flattenAll 输出全部节点并带层级', () => {
  const tree = [
    {
      id: 'p1', name: '餐饮', color: '#111', sortOrder: 2,
      children: [{ id: 'c1', name: '午餐', sortOrder: null }]
    },
    { id: 'p2', name: '读书', sortOrder: undefined }
  ]
  const all = f.flattenAll(tree)
  assert.deepEqual(all.map((x) => x.label), ['餐饮', '餐饮/午餐', '读书'])
  assert.deepEqual(all.map((x) => x.depth), [0, 1, 0])
  assert.equal(all[0].color, '#111')
  assert.equal(all[0].sortOrder, 2)
  assert.equal(all[1].sortOrder, 0)
  assert.equal(all[1].status, 'active')
  assert.equal(all[1].color, '')
  assert.equal(all[2].sortOrder, 0)
  assert.deepEqual(f.flattenAll(null), [])
})

test('recordRow 兼容旧展示口径', () => {
  assert.equal(f.recordRow(null), null)
  const expense = f.recordRow({
    businessType: 'expense', amount: 1234, categoryName: '餐饮',
    fromAccount: { name: '现金', tailNo: '1234' },
    ownerName: '张三', createdAt: new Date(2026, 5, 1, 8, 30).getTime(),
    tags: [{ name: '家庭' }, { name: '孩子' }]
  })
  assert.equal(expense.typeLabel, '支出')
  assert.equal(expense.directionLabel, '支出')
  assert.equal(expense.amountText, '-12.34')
  assert.equal(expense.rawAmountText, '12.34')
  assert.equal(expense.accountText, '现金（尾号1234）')
  assert.equal(expense.categoryText, '餐饮')
  assert.equal(expense.tagText, '家庭、孩子')
  assert.equal(expense.ownerText, '张三')
  assert.equal(expense.createdText, '2026-06-01 08:30')
  assert.equal(expense.roleLabel, '正常')
  assert.equal(expense.flagText, '')

  const transfer = f.recordRow({
    businessType: 'transfer', amount: 50000,
    fromAccount: { name: '工资卡' }, toAccount: { name: '储蓄卡' }
  })
  assert.equal(transfer.amountText, '500.00')
  assert.equal(transfer.accountText, '工资卡 → 储蓄卡')
  assert.equal(transfer.directionLabel, '')
  assert.equal(transfer.typeLabel, '调拨')
  assert.equal(transfer.categoryText, '未分类')
  assert.equal(transfer.ownerText, '公共支出')

  const refund = f.recordRow({ businessType: 'refund', amount: 800, categoryPath: '餐饮/午餐' })
  assert.equal(refund.amountText, '-8.00')
  assert.equal(refund.categoryText, '餐饮/午餐')
  assert.equal(refund.typeLabel, '退款')

  const reversal = f.recordRow({
    businessType: 'expense', amount: -2000, recordRole: 'reversal',
    specialFlag: 'investment_loss', principalAmount: 0, interestAmount: null
  })
  assert.equal(reversal.amountText, '- 20.00（冲红）')
  assert.equal(reversal.roleLabel, '冲红')
  assert.equal(reversal.flagText, '投资亏损')
  assert.equal(reversal.principalText, '0.00')
  assert.equal(reversal.interestText, '')

  const income = f.recordRow({ businessType: 'income', amount: 100000, recordRole: 'correction' })
  assert.equal(income.amountText, '1000.00')
  assert.equal(income.roleLabel, '更正')
  assert.equal(income.directionLabel, '收入')

  // 旧口径只给 expense 加负号，opening/adjustment 保留原符号
  const opening = f.recordRow({ businessType: 'opening', amount: 100 })
  assert.equal(opening.amountText, '1.00')
  assert.equal(opening.typeLabel, '期初')
  const adjustment = f.recordRow({ businessType: 'adjustment', amount: -100 })
  assert.equal(adjustment.amountText, '-1.00')
  assert.equal(adjustment.typeLabel, '调整')
})

test('pickColor 稳定且落在调色板内', () => {
  assert.equal(f.pickColor(''), f.PALETTE[0])
  assert.equal(f.pickColor(null), f.PALETTE[0])
  assert.equal(f.pickColor('abc'), f.pickColor('abc'))
  assert.ok(f.PALETTE.includes(f.pickColor('餐饮')))
  assert.ok(f.PALETTE.includes(f.pickColor('工资')))
  assert.equal(f.PALETTE.length, 8)
})

test('类别颜色映射与回退', () => {
  const map = f.buildCategoryMap({
    income: [{ id: 'c1', color: '#111', children: [{ id: 'c2', color: '#222' }] }],
    expense: [{ id: 'c3', color: '' }, { id: 'c4', color: '#444', children: [{ id: 'c5', color: '#555' }] }]
  })
  assert.deepEqual(map, { c1: '#111', c2: '#222', c4: '#444', c5: '#555' })
  assert.deepEqual(f.buildCategoryMap(null), {})
  assert.equal(f.catColor('c4', '餐饮', map), '#444')
  assert.equal(f.catColor('missing', '餐饮', map), f.pickColor('餐饮'))
  assert.equal(f.catColor('', '餐饮', map), f.pickColor('餐饮'))
  assert.equal(f.catColor(null, null, null), f.pickColor('other'))
})

test('recordItem 流水展示行：收支/退款/冲红/调拨', () => {
  assert.equal(f.recordItem(null), null)

  const expense = f.recordItem({
    businessType: 'expense', amount: 1234, categoryId: 'c1', categoryName: '餐饮',
    fromAccount: { name: '现金', tailNo: '1234' }, ownerName: '张三', actorName: '李四',
    businessDate: '2026-12-25', remark: '午饭', tags: [{ name: '孩子' }]
  }, { c1: '#12a150' })
  assert.equal(expense.kind, 'expense')
  assert.equal(expense.signClass, 'out')
  assert.equal(expense.amountDisplay, '−¥12.34')
  assert.equal(expense.title, '餐饮')
  assert.equal(expense.color, '#12a150')
  assert.equal(expense.accountText, '现金（尾号1234）')
  assert.equal(expense.subText, '现金（尾号1234） · 张三 · 李四')
  assert.equal(expense.ownerText, '张三')
  assert.equal(expense.tagText, '孩子')
  assert.equal(expense.dateText, '2026-12-25')
  assert.equal(expense.remarkText, '午饭')
  assert.equal(expense.roleText, '')
  assert.equal(expense.isReversal, false)
  assert.equal(expense.flagText, '')

  const sameActor = f.recordItem({
    businessType: 'income', amount: 50000, categoryName: '工资',
    toAccount: { name: '工资卡' }, ownerName: '张三', actorName: '张三'
  })
  assert.equal(sameActor.signClass, 'in')
  assert.equal(sameActor.amountDisplay, '+¥500.00')
  assert.equal(sameActor.title, '工资')
  assert.equal(sameActor.accountText, '工资卡')
  assert.equal(sameActor.subText, '工资卡 · 张三')

  const noOwner = f.recordItem({ businessType: 'expense', amount: 100 })
  assert.equal(noOwner.title, '未分类')
  assert.equal(noOwner.ownerText, '公共支出')
  assert.equal(noOwner.subText, '')
  assert.equal(noOwner.signClass, 'out')

  const refund = f.recordItem({ businessType: 'refund', amount: 800, categoryName: '餐饮' })
  assert.equal(refund.signClass, 'refund')
  assert.equal(refund.amountDisplay, '+¥8.00')
  assert.equal(refund.title, '餐饮 · 退款')

  const refundNoCat = f.recordItem({ businessType: 'refund', amount: 800 })
  assert.equal(refundNoCat.title, '未分类')

  const reversal = f.recordItem({
    businessType: 'expense', amount: -500, recordRole: 'reversal', categoryName: '餐饮',
    specialFlag: 'investment_loss', ownerName: '张三', actorName: '张三'
  })
  assert.equal(reversal.isReversal, true)
  assert.equal(reversal.signClass, 'gray')
  assert.equal(reversal.amountDisplay, '− ¥5.00（冲红）')
  assert.equal(reversal.roleText, '冲红')
  assert.equal(reversal.flagText, '投资亏损')

  const transfer = f.recordItem({
    businessType: 'transfer', amount: 50000,
    fromAccount: { name: 'A' }, toAccount: { name: 'B' }
  })
  assert.equal(transfer.title, '调拨')
  assert.equal(transfer.signClass, 'gray')
  assert.equal(transfer.amountDisplay, '¥500.00')
  assert.equal(transfer.color, '#94a3b8')
  assert.equal(transfer.accountText, 'A → B')
  assert.equal(transfer.subText, 'A → B')

  const externalIn = f.recordItem({ businessType: 'transfer', amount: 100, transferKind: 'external_in' })
  assert.equal(externalIn.title, '借入 / 外部转入')

  const opening = f.recordItem({ businessType: 'opening', amount: 10000, assetName: '房产' })
  assert.equal(opening.title, '期初建账')
  assert.equal(opening.color, '#94a3b8')
  assert.equal(opening.accountText, '房产')

  const adjustment = f.recordItem({
    businessType: 'adjustment', amount: 300, liabilityName: '房贷', recordRole: 'correction'
  })
  assert.equal(adjustment.title, '余额调整')
  assert.equal(adjustment.accountText, '房贷')
  assert.equal(adjustment.roleText, '更正')
})

test('月份工具：解析/偏移/标签/区间', () => {
  assert.deepEqual(f.parseMonth('2026-12'), { y: 2026, m: 12 })
  assert.deepEqual(f.parseMonth(''), { y: 0, m: 0 })
  assert.deepEqual(f.parseMonth('abc'), { y: 0, m: 0 })

  assert.equal(f.monthAdd('2026-12', 1), '2027-01')
  assert.equal(f.monthAdd('2026-01', -1), '2025-12')
  assert.equal(f.monthAdd('2026-03', -1), '2026-02')
  assert.equal(f.monthAdd('2026-03', 0), '2026-03')
  assert.equal(f.monthAdd('bad', 1), 'bad')

  assert.equal(f.monthLabel('2026-01'), '2026年1月')
  assert.equal(f.monthLabel('2026-12'), '2026年12月')
  assert.equal(f.monthLabel(''), '')

  assert.deepEqual(f.monthRange('2026-02'), { dateFrom: '2026-02-01', dateTo: '2026-02-28' })
  assert.deepEqual(f.monthRange('2024-02'), { dateFrom: '2024-02-01', dateTo: '2024-02-29' })
  assert.deepEqual(f.monthRange('2026-12'), { dateFrom: '2026-12-01', dateTo: '2026-12-31' })
  assert.deepEqual(f.monthRange(''), { dateFrom: '', dateTo: '' })

  assert.deepEqual(f.yearRange('2026'), { dateFrom: '2026-01-01', dateTo: '2026-12-31' })
  assert.deepEqual(f.yearRange(2026), { dateFrom: '2026-01-01', dateTo: '2026-12-31' })
})

test('dayLabel 日期转中文标签', () => {
  assert.equal(f.dayLabel('2026-12-25'), '12月25日 周五')
  assert.equal(f.dayLabel('2026-01-01'), '1月1日 周四')
  assert.equal(f.dayLabel('2026-12-06'), '12月6日 周日')
  assert.equal(f.dayLabel('bad'), 'bad')
  assert.equal(f.dayLabel(''), '')
  assert.equal(f.dayLabel(null), '')
})
