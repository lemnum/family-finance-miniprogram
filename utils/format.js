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

// 配置事件（审计页）动作名 → 中文
const ACTION_LABEL = {
  'member.invite': '邀请成员',
  'member.invite.revoke': '撤销成员邀请',
  'member.join': '成员加入',
  'member.leave': '退出账本',
  'member.remove': '移除成员',
  'member.role.write': '调整成员角色',
  'member.transfer_owner': '转让创建者',
  'role.permission.write': '调整角色权限',
  'ledger.settings.write': '修改账本设置',
  'category.create': '新增类别',
  'category.rename': '重命名类别',
  'category.enable': '启用类别',
  'category.disable': '停用类别',
  'tag.create': '新增标签',
  'tag.rename': '重命名标签',
  'tag.delete': '删除标签',
  'account.create': '新增账户',
  'account.update': '修改账户',
  'account.status': '调整账户状态',
  'account.credit_limit': '修改信用额度',
  'asset.create': '新增资产',
  'asset.update': '修改资产',
  'liability.create': '登记负债',
  'liability.update': '修改负债',
  'liability.settle': '结清负债',
  'user.rename': '修改用户名'
}

const TARGET_TYPE_LABEL = {
  ledger: '账本',
  ledger_member: '成员',
  ledger_invite: '账本邀请',
  ledger_role_permission: '角色权限',
  category: '类别',
  tag: '标签',
  account: '账户',
  asset: '资产',
  liability: '负债',
  user: '用户'
}

function actionLabel(action) {
  if (!action) return ''
  return ACTION_LABEL[action] || action
}

function targetTypeLabel(type) {
  if (!type) return ''
  return TARGET_TYPE_LABEL[type] || type
}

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

// ------------------------------------------------------------------ 金额 / 月份 / 类别色（V2 交互）

const PALETTE = ['#3366ff', '#12a150', '#f59e0b', '#e5484d', '#a855f7', '#0ea5e9', '#ec4899', '#94a3b8']

// 千分位金额（分 → '12,345.67'）
function money(fen) {
  const n = Number(fen || 0)
  const neg = n < 0
  const s = (Math.abs(n) / 100).toFixed(2)
  const parts = s.split('.')
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (neg ? '-' : '') + parts.join('.')
}

function yuan(fen) {
  const n = Number(fen || 0)
  return (n < 0 ? '-¥' : '¥') + money(Math.abs(n))
}

function pickColor(seed) {
  const s = String(seed || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100000
  return PALETTE[h % PALETTE.length]
}

// 类别树 → id→color 映射（流水行数据只有 categoryId，颜色由前端补齐）
function buildCategoryMap(cats) {
  const map = {}
  const walk = (nodes) => {
    ;(nodes || []).forEach((n) => {
      if (n && n.id && n.color) map[n.id] = n.color
      if (n && n.children && n.children.length) walk(n.children)
    })
  }
  if (cats) {
    walk(cats.income)
    walk(cats.expense)
  }
  return map
}

function catColor(categoryId, categoryName, colorMap) {
  if (colorMap && categoryId && colorMap[categoryId]) return colorMap[categoryId]
  return pickColor(categoryName || categoryId || 'other')
}

// 流水展示行：统一给首页 / 流水 / 详情用（不改变 recordRow 的旧口径）
function recordItem(r, colorMap) {
  if (!r) return null
  const bt = r.businessType
  const isReversal = r.recordRole === 'reversal'
  const from = r.fromAccount
  const to = r.toAccount
  let accountText = ''
  if (from && to) accountText = from.name + ' → ' + to.name
  else if (from) accountText = from.name + (from.tailNo ? '（尾号' + from.tailNo + '）' : '')
  else if (to) accountText = to.name + (to.tailNo ? '（尾号' + to.tailNo + '）' : '')
  else if (r.assetName) accountText = r.assetName
  else if (r.liabilityName) accountText = r.liabilityName
  let amountText = yuan(r.amount)
  let signClass = 'gray'
  if (isReversal) {
    signClass = 'gray'
    amountText = '− ' + yuan(Math.abs(r.amount)) + '（冲红）'
  } else if (bt === 'expense') {
    signClass = 'out'
    amountText = '−' + yuan(r.amount)
  } else if (bt === 'income') {
    signClass = 'in'
    amountText = '+' + yuan(r.amount)
  } else if (bt === 'refund') {
    signClass = 'refund'
    amountText = '+' + yuan(r.amount)
  }
  let title = ''
  if (bt === 'expense' || bt === 'income' || bt === 'refund') {
    title = r.categoryName || '未分类'
  } else if (bt === 'transfer') {
    title = r.transferKind === 'external_in' ? '借入 / 外部转入' : '调拨'
  } else if (bt === 'opening') {
    title = '期初建账'
  } else if (bt === 'adjustment') {
    title = '余额调整'
  } else {
    title = TYPE_LABEL[bt] || bt
  }
  if (bt === 'refund' && title !== '未分类') title += ' · 退款'
  const ownerName = r.ownerName || '公共支出'
  const subParts = []
  if (accountText) subParts.push(accountText)
  if (ownerName && ownerName !== '公共支出') subParts.push(ownerName)
  if (r.actorName && r.actorName !== ownerName) subParts.push(r.actorName)
  const color = bt === 'transfer' || bt === 'opening' || bt === 'adjustment'
    ? '#94a3b8'
    : catColor(r.categoryId, title, colorMap)
  return Object.assign({}, r, {
    kind: bt,
    isReversal,
    color,
    title,
    subText: subParts.join(' · '),
    amountDisplay: amountText,
    signClass,
    ownerText: ownerName,
    accountText,
    tagText: (r.tags || []).map((t) => t.name).join('、'),
    flagText: r.specialFlag === 'investment_loss' ? '投资亏损' : '',
    roleText: r.recordRole === 'reversal' ? '冲红' : (r.recordRole === 'correction' ? '更正' : ''),
    dateText: r.businessDate || '',
    remarkText: r.remark || ''
  })
}

// ------------------------------------------------------------------ 月份工具

function pad2s(n) { return String(n).padStart(2, '0') }

function parseMonth(m) {
  const p = String(m || '').split('-')
  return { y: parseInt(p[0], 10) || 0, m: parseInt(p[1], 10) || 0 }
}

function monthAdd(m, delta) {
  const p = parseMonth(m)
  if (!p.y || !p.m) return m
  const d = new Date(p.y, p.m - 1 + delta, 1)
  return d.getFullYear() + '-' + pad2s(d.getMonth() + 1)
}

function monthLabel(m) {
  const p = parseMonth(m)
  if (!p.y || !p.m) return ''
  return p.y + '年' + p.m + '月'
}

function monthRange(m) {
  const p = parseMonth(m)
  if (!p.y || !p.m) return { dateFrom: '', dateTo: '' }
  const last = new Date(p.y, p.m, 0).getDate()
  return { dateFrom: m + '-01', dateTo: m + '-' + pad2s(last) }
}

function yearRange(y) {
  return { dateFrom: y + '-01-01', dateTo: y + '-12-31' }
}

function dayLabel(dateStr) {
  const p = String(dateStr || '').split('-')
  if (p.length !== 3) return dateStr || ''
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()] || ''
  return Number(p[1]) + '月' + Number(p[2]) + '日 ' + wd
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
  ACTION_LABEL,
  TARGET_TYPE_LABEL,
  actionLabel,
  targetTypeLabel,
  PALETTE,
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
  recordRow,
  money,
  yuan,
  pickColor,
  buildCategoryMap,
  catColor,
  recordItem,
  parseMonth,
  monthAdd,
  monthLabel,
  monthRange,
  yearRange,
  dayLabel
}
