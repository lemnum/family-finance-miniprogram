// 金额（分）/日期/枚举展示工具
const TYPE_LABEL = {
  income: '收入',
  expense: '支出',
  refund: '退款',
  transfer: '调拨',
  opening: '期初',
  adjustment: '调整'
}

const DIRECTION_LABEL = { income: '收入', expense: '支出' }

const PERIOD_LABEL = { month: '月', quarter: '季', year: '年' }

const LEDGER_PERM_LABEL = {
  'record.write': '记账',
  'plan.write': '长期计划',
  'budget.write': '预算',
  'asset.write': '资产',
  'liability.write': '负债',
  'tag.write': '标签',
  'category.write': '类别',
  'account.write': '账户',
  'member.invite': '邀请成员',
  'member.remove': '移除成员',
  'member.role.write': '调整角色',
  'role.permission.write': '配置角色权限',
  'ledger.settings.write': '账本设置'
}

const ACCOUNT_TYPE_LABEL = {
  bank: '储蓄卡',
  credit_card: '信用卡',
  cash: '现金',
  third_party: '第三方支付',
  other: '其他'
}

const ASSET_TYPE_LABEL = {
  wealth: '理财',
  stock: '股票',
  bond: '债券',
  property: '不动产',
  other: '其他'
}

const ASSET_STATUS_LABEL = {
  holding: '持有中',
  matured: '已到期',
  sold: '已卖出',
  disposed: '已处置'
}

const LIABILITY_TYPE_LABEL = {
  mortgage: '房贷',
  car_loan: '车贷',
  credit_loan: '信用贷',
  other: '其他'
}

const PLAN_STATUS_LABEL = { active: '进行中', paused: '已暂停', ended: '已结束' }

const PENDING_STATUS_LABEL = { pending: '待确认', frozen: '已冻结', confirmed: '已确认', skipped: '已跳过' }

function pad2(n) {
  return String(n).padStart(2, '0')
}

function fenToYuan(fen) {
  const n = Number(fen || 0)
  return (n / 100).toFixed(2)
}

function yuanToFen(str) {
  const s = String(str === undefined || str === null ? '' : str).trim()
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return NaN
  const neg = s.charAt(0) === '-'
  const t = neg ? s.slice(1) : s
  const parts = t.split('.')
  const yuan = parseInt(parts[0], 10)
  const cents = (parts[1] || '').padEnd(2, '0')
  const v = yuan * 100 + parseInt(cents, 10)
  return neg ? -v : v
}

function positiveFen(str) {
  const v = yuanToFen(str)
  return isNaN(v) || v <= 0 ? NaN : v
}

function today() {
  const d = new Date()
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

function currentMonth() {
  const d = new Date()
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1)
}

function currentYear() {
  return String(new Date().getFullYear())
}

function formatTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
}

function toastError(err) {
  const msg = (err && err.message) || '操作失败'
  wx.showToast({ title: msg, icon: 'none', duration: 2200 })
}

function confirmThen(title, content, fn) {
  wx.showModal({
    title,
    content,
    success: (r) => {
      if (r.confirm) fn()
    }
  })
}

// 把类别树按方向摊平成叶子列表（label 为「父/子」路径）
function flattenLeaves(tree, prefix, out) {
  const list = out || []
  const pre = prefix || ''
  ;(tree || []).forEach((n) => {
    const label = pre ? pre + '/' + n.name : n.name
    if (n.children && n.children.length > 0) {
      flattenLeaves(n.children, label, list)
    } else {
      list.push({ id: n.id, name: n.name, label, direction: n.direction, status: n.status || 'active' })
    }
  })
  return list
}

// 任意节点扁平列表（含父节点，编辑父级时使用）
function flattenAll(tree, depth, prefix, out) {
  const list = out || []
  const d = depth === undefined ? 0 : depth
  const pre = prefix || ''
  ;(tree || []).forEach((n) => {
    const label = pre ? pre + '/' + n.name : n.name
    list.push({
      id: n.id, name: n.name, label, depth: d,
      status: n.status || 'active',
      color: n.color || '',
      sortOrder: n.sortOrder === null || n.sortOrder === undefined ? 0 : n.sortOrder
    })
    if (n.children && n.children.length) flattenAll(n.children, d + 1, label, list)
  })
  return list
}

// 记录展示行（列表/详情复用）
function recordRow(r) {
  if (!r) return null
  const account = r.fromAccount || r.toAccount
  const accountText = r.fromAccount && r.toAccount
    ? r.fromAccount.name + ' → ' + r.toAccount.name
    : (account ? account.name + (account.tailNo ? '（尾号' + account.tailNo + '）' : '') : '')
  const isOut = r.businessType === 'expense' || r.businessType === 'adjustment' || r.businessType === 'opening' || r.businessType === 'refund'
  let amountText = fenToYuan(r.amount)
  if (r.businessType === 'refund') amountText = '-' + amountText
  else if (r.recordRole === 'reversal') amountText = '- ' + fenToYuan(Math.abs(r.amount)) + '（冲红）'
  else if (r.businessType === 'expense' && isOut) amountText = '-' + amountText
  return Object.assign({}, r, {
    typeLabel: TYPE_LABEL[r.businessType] || r.businessType,
    directionLabel: DIRECTION_LABEL[r.businessType] || '',
    amountText,
    rawAmountText: fenToYuan(r.amount),
    principalText: r.principalAmount === null || r.principalAmount === undefined ? '' : fenToYuan(r.principalAmount),
    interestText: r.interestAmount === null || r.interestAmount === undefined ? '' : fenToYuan(r.interestAmount),
    accountText,
    categoryText: r.categoryName || (r.categoryPath || '未分类'),
    tagText: (r.tags || []).map((t) => t.name).join('、'),
    ownerText: r.ownerName || '公共支出',
    createdText: formatTime(r.createdAt),
    flagText: r.specialFlag === 'investment_loss' ? '投资亏损' : '',
    roleLabel: r.recordRole === 'reversal' ? '冲红' : (r.recordRole === 'correction' ? '更正' : '正常')
  })
}

module.exports = {
  TYPE_LABEL,
  DIRECTION_LABEL,
  PERIOD_LABEL,
  LEDGER_PERM_LABEL,
  ACCOUNT_TYPE_LABEL,
  ASSET_TYPE_LABEL,
  ASSET_STATUS_LABEL,
  LIABILITY_TYPE_LABEL,
  PLAN_STATUS_LABEL,
  PENDING_STATUS_LABEL,
  pad2,
  fenToYuan,
  yuanToFen,
  positiveFen,
  today,
  currentMonth,
  currentYear,
  formatTime,
  toastError,
  confirmThen,
  flattenLeaves,
  flattenAll,
  recordRow
}
