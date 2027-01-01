// 账单导入（微信 / 支付宝）纯函数层：汇总、筛选、账户映射、批量重映射、入账载荷构建。
// 契约见 family-finance/docs/api/import.md。页面只持有 item 数组，派生展示用 viewRows。

const ACTION_LABEL = { expense: '支出', income: '收入', transfer: '转账', refund: '退款', skip: '跳过' }
const ACTION_ORDER = ['expense', 'income', 'transfer', 'refund', 'skip']

const ISSUE_LABEL = {
  amount: '金额异常',
  date: '日期异常',
  fromAccount: '缺转出账户',
  toAccount: '缺转入账户',
  category: '缺类别',
  beforeLedger: '早于账本创建日',
  future: '日期晚于今天',
  refundUnmatched: '未匹配到原支出'
}

const FLAG_LABEL = {
  duplicate: '已入账/重复',
  prevSkipped: '上次已忽略',
  closed: '交易已关闭',
  ruleSkip: '规则跳过',
  refundedHint: '状态含已退款'
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function pad2s(n) { return String(n).padStart(2, '0') }

function todayStr() {
  const d = new Date()
  return d.getFullYear() + '-' + pad2s(d.getMonth() + 1) + '-' + pad2s(d.getDate())
}

function cloneItem(it) {
  return Object.assign({}, it, {
    issues: (it.issues || []).slice(),
    flags: (it.flags || []).slice()
  })
}

function indexTargets(targets) {
  const map = {}
  ;(targets || []).forEach((t) => { map[t.id] = t })
  return map
}

function hasAccount(target, id) {
  return !!(id && target && (target.accounts || []).some((a) => a.id === id))
}

function hasCategory(target, direction, id) {
  return !!(id && target && ((target.categories || {})[direction] || []).some((c) => c.id === id))
}

// 按当前字段重算单行：issues / flags / included（纯函数，返回新对象）
function computeItem(raw, targetMap, today) {
  const it = cloneItem(raw)
  const issues = []
  const rawFlags = it.flags || []
  // closed / ruleSkip 属于「跳过」态标记：改回入账后隐藏，改回跳过时恢复
  const flags = rawFlags.filter((f) => f !== 'closed' && f !== 'ruleSkip')
  const target = targetMap[it.ledgerId] || null
  const action = it.action
  const amt = it.amount
  const hasAmount = typeof amt === 'number' && isFinite(amt) && Math.floor(amt) === amt && amt > 0
  if (!hasAmount) issues.push('amount')
  const dateOk = DATE_RE.test(it.date || '')
  if (!dateOk) issues.push('date')

  if (action !== 'skip') {
    if (action === 'expense') {
      if (!hasAccount(target, it.fromAccountId)) issues.push('fromAccount')
      if (!hasCategory(target, 'expense', it.categoryId)) issues.push('category')
    } else if (action === 'income') {
      if (!hasAccount(target, it.toAccountId)) issues.push('toAccount')
      if (!hasCategory(target, 'income', it.categoryId)) issues.push('category')
    } else if (action === 'transfer') {
      if (!hasAccount(target, it.fromAccountId)) issues.push('fromAccount')
      if (!it.toAccountId || it.toAccountId === it.fromAccountId || !hasAccount(target, it.toAccountId)) {
        issues.push('toAccount')
      }
    } else if (action === 'refund') {
      if (!it.refundOfKey) issues.push('refundUnmatched')
    } else {
      issues.push('amount')
    }
  }

  if (dateOk && target && target.createdDate && it.date < target.createdDate) issues.push('beforeLedger')
  if (dateOk && today && it.date > today) issues.push('future')
  if (action === 'skip' && rawFlags.indexOf('closed') >= 0) flags.push('closed')
  if (action === 'skip' && rawFlags.indexOf('ruleSkip') >= 0) flags.push('ruleSkip')

  it.issues = issues
  it.flags = flags
  it.included = action !== 'skip' && issues.length === 0 &&
    flags.indexOf('duplicate') < 0 && flags.indexOf('prevSkipped') < 0
  return it
}

// 预览返回的 items → 页面持有的工作副本（记录 origAction 以便「恢复入账」）
function normalizeItems(items, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  return (items || []).map((raw) => {
    const it = cloneItem(raw)
    if (!it.origAction) it.origAction = raw.action
    return computeItem(it, map, now)
  })
}

// 统计（只统计 included 行的类型分布与金额）
function summarize(items) {
  const s = {
    total: 0, included: 0, blocked: 0, duplicate: 0, prevSkipped: 0, skip: 0,
    expenseCount: 0, incomeCount: 0, transferCount: 0, refundCount: 0,
    expenseTotal: 0, incomeTotal: 0, transferTotal: 0, refundTotal: 0
  }
  ;(items || []).forEach((it) => {
    s.total += 1
    const flags = it.flags || []
    if (flags.indexOf('duplicate') >= 0) s.duplicate += 1
    if (flags.indexOf('prevSkipped') >= 0) s.prevSkipped += 1
    if (it.action === 'skip') s.skip += 1
    if ((it.issues || []).length > 0) s.blocked += 1
    if (it.included) {
      s.included += 1
      const amt = Number(it.amount) || 0
      if (it.action === 'expense') { s.expenseCount += 1; s.expenseTotal += amt }
      else if (it.action === 'income') { s.incomeCount += 1; s.incomeTotal += amt }
      else if (it.action === 'transfer') { s.transferCount += 1; s.transferTotal += amt }
      else if (it.action === 'refund') { s.refundCount += 1; s.refundTotal += amt }
    }
  })
  return s
}

// 筛选：scope / payMethod（'' 表示未注明；null=全部）/ ledgerId / owner / action / issue / dateFrom / dateTo / keyword
function filterItems(items, filters) {
  const f = filters || {}
  const kw = (f.keyword || '').trim().toLowerCase()
  return (items || []).filter((it) => {
    const flags = it.flags || []
    switch (f.scope) {
      case 'included': if (!it.included) return false; break
      case 'blocked': if (!(it.issues || []).length) return false; break
      case 'duplicate': if (flags.indexOf('duplicate') < 0) return false; break
      case 'prevSkipped': if (flags.indexOf('prevSkipped') < 0) return false; break
      case 'skipped': if (it.action !== 'skip') return false; break
      case 'refundedHint': if (flags.indexOf('refundedHint') < 0) return false; break
      default: break
    }
    if (f.payMethod !== null && f.payMethod !== undefined && f.payMethod !== '__all__') {
      if ((it.payMethod || '') !== f.payMethod) return false
    }
    if (f.ledgerId && it.ledgerId !== f.ledgerId) return false
    if (f.owner) {
      if (f.owner === '__public__') {
        if (it.ownerUserId) return false
      } else if (f.owner === '__all__') {
        // 全部
      } else if (it.ownerUserId !== f.owner) return false
    }
    if (f.action && it.action !== f.action) return false
    if (f.issue && (it.issues || []).indexOf(f.issue) < 0) return false
    // 日期范围：date 为 YYYY-MM-DD，直接字典序比较；缺日期 / 非法日期的行不命中
    if (f.dateFrom && (!it.date || it.date < f.dateFrom)) return false
    if (f.dateTo && (!it.date || it.date > f.dateTo)) return false
    if (kw) {
      const hay = [it.counterparty, it.goods, it.payMethod, it.externalNo, it.remark,
        it.categoryName, it.status, it.platformType, it.platformCategory].join(' ').toLowerCase()
      if (hay.indexOf(kw) < 0) return false
    }
    return true
  })
}

function activeChips(filters, targets) {
  const f = filters || {}
  const out = []
  if (f.payMethod !== null && f.payMethod !== undefined && f.payMethod !== '__all__') {
    out.push({ key: 'payMethod', label: '支付方式：' + (f.payMethod || '未注明') })
  }
  if (f.ledgerId) {
    const t = (targets || []).find((x) => x.id === f.ledgerId)
    if (t) out.push({ key: 'ledgerId', label: '账本：' + t.name })
  }
  if (f.owner) {
    if (f.owner === '__public__') out.push({ key: 'owner', label: '归属：公共' })
    else if (f.owner !== '__all__') {
      let name = f.owner
      ;(targets || []).forEach((t) => (t.members || []).forEach((m) => { if (m.userId === f.owner) name = m.name }))
      out.push({ key: 'owner', label: '归属：' + name })
    }
  }
  if (f.action) out.push({ key: 'action', label: '类型：' + (ACTION_LABEL[f.action] || f.action) })
  if (f.issue) out.push({ key: 'issue', label: '问题：' + (ISSUE_LABEL[f.issue] || f.issue) })
  if (f.dateFrom) out.push({ key: 'dateFrom', label: '日期：' + f.dateFrom + ' 起' })
  if (f.dateTo) out.push({ key: 'dateTo', label: '日期：' + f.dateTo + ' 止' })
  if (f.keyword && String(f.keyword).trim()) out.push({ key: 'keyword', label: '关键词：' + String(f.keyword).trim() })
  return out
}

function accountName(target, id) {
  if (!id || !target) return ''
  const a = (target.accounts || []).find((x) => x.id === id)
  return a ? a.name : ''
}

function categoryPath(target, id) {
  if (!id || !target) return ''
  const cats = target.categories || {}
  const all = (cats.expense || []).concat(cats.income || [])
  const c = all.find((x) => x.id === id)
  return c ? (c.path || c.name) : ''
}

function memberName(target, userId) {
  if (!userId || !target) return ''
  const m = (target.members || []).find((x) => x.userId === userId)
  return m ? m.name : ''
}

// 单行展示模型
function viewRow(it, target, entryLedgerId) {
  const action = it.action
  const amt = Number(it.amount) || 0
  let accountText = ''
  if (action === 'expense') accountText = accountName(target, it.fromAccountId) || '未选账户'
  else if (action === 'income') accountText = accountName(target, it.toAccountId) || '未选账户'
  else if (action === 'transfer') {
    const from = accountName(target, it.fromAccountId) || '未选'
    const to = accountName(target, it.toAccountId) || '未选'
    accountText = from + ' → ' + to
  } else if (action === 'refund') {
    accountText = accountName(target, it.toAccountId) || '继承原单账户'
  }
  let categoryText = ''
  if (action === 'expense' || action === 'income') {
    categoryText = categoryPath(target, it.categoryId) || '未选类别'
  } else if (action === 'refund') {
    categoryText = '继承原单类别'
  }
  const sign = action === 'expense' ? '-' : (action === 'income' || action === 'refund' ? '+' : '')
  return {
    key: it.externalKey,
    rowNo: it.rowNo,
    title: it.counterparty || it.goods || it.platformType || '未知交易',
    sub: [it.platformType, it.payMethod || '未注明支付方式', it.status].filter(Boolean).join(' · '),
    date: it.date || '',
    dateText: it.date || '日期异常',
    amountText: sign + (amt / 100).toFixed(2),
    amountSign: sign,
    action,
    actionLabel: ACTION_LABEL[action] || action,
    actionClass: action === 'expense' ? 'out' : (action === 'income' || action === 'refund' ? 'in' : (action === 'transfer' ? 'move' : 'muted')),
    ledgerId: it.ledgerId,
    ledgerName: (target && target.name) || '',
    showLedger: !!entryLedgerId && it.ledgerId !== entryLedgerId,
    categoryText,
    accountText,
    ownerText: it.ownerUserId ? (memberName(target, it.ownerUserId) || it.ownerName || '未知成员') : '公共',
    issueLabels: (it.issues || []).map((x) => ISSUE_LABEL[x] || x),
    flagLabels: (it.flags || []).map((x) => FLAG_LABEL[x] || x),
    included: !!it.included,
    stateClass: !it.included && (it.flags || []).indexOf('duplicate') >= 0 ? 'dup'
      : (!it.included ? 'blocked' : (action === 'transfer' ? 'move' : 'ok'))
  }
}

function viewRows(items, targets, entryLedgerId) {
  const map = indexTargets(targets)
  return (items || []).map((it) => viewRow(it, map[it.ledgerId] || null, entryLedgerId))
}

// ------------------------------------------------------------------ 编辑 / 批量操作

// 支付方式 → 账户：同步该支付方式下尚未手动改动（空或仍等于上次建议）的支出/收入/转账行
function mapPayMethod(items, payMethodKey, accountId, prevAccountId, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const key = payMethodKey || ''
  return (items || []).map((raw) => {
    if ((raw.payMethod || '') !== key) return raw
    const it = cloneItem(raw)
    if (it.action === 'expense') {
      if (!it.fromAccountId || it.fromAccountId === prevAccountId) it.fromAccountId = accountId
    } else if (it.action === 'income') {
      if (!it.toAccountId || it.toAccountId === prevAccountId) it.toAccountId = accountId
    } else if (it.action === 'transfer') {
      if (!it.fromAccountId || it.fromAccountId === prevAccountId) it.fromAccountId = accountId
    } else {
      return raw
    }
    return computeItem(it, map, now)
  })
}

// 恢复 / 取消入账：duplicate 行始终不可恢复；issues 未解决时不允许恢复
function setInclude(items, keys, include, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  return (items || []).map((raw) => {
    if (!keySet.has(raw.externalKey)) return raw
    const it = cloneItem(raw)
    if (include) {
      if ((it.flags || []).indexOf('duplicate') >= 0) return raw
      if (it.action === 'skip') it.action = it.origAction || 'expense'
      it.flags = (it.flags || []).filter((f) => f !== 'prevSkipped')
      return computeItem(it, map, now)
    }
    it.action = 'skip'
    return computeItem(it, map, now)
  })
}

function batchSetOwner(items, keys, ownerId, ownerName, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  return (items || []).map((raw) => {
    if (!keySet.has(raw.externalKey)) return raw
    const it = cloneItem(raw)
    it.ownerUserId = ownerId || null
    it.ownerName = ownerId ? (ownerName || '') : null
    return computeItem(it, map, now)
  })
}

// 改目标账本 + 同名重映射（类别按 path→name，账户按 name→tailNo，归属人不在目标账本则置公共）
function changeLedger(items, keys, newLedgerId, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  const newT = map[newLedgerId]
  if (!newT) return items
  return (items || []).map((raw) => {
    if (!keySet.has(raw.externalKey)) return raw
    if (raw.ledgerId === newLedgerId) return raw
    const oldT = map[raw.ledgerId] || null
    const it = cloneItem(raw)
    if (it.action === 'refund') {
      it.categoryId = null
      it.categoryName = null
    } else {
      const oldPath = oldT ? categoryPath(oldT, it.categoryId) : ''
      const oldCats = oldT ? ((oldT.categories || {}).expense || []).concat((oldT.categories || {}).income || []) : []
      const oldCat = oldCats.find((c) => c.id === it.categoryId) || null
      const dir = oldCat ? oldCat.direction : (it.action === 'income' ? 'income' : 'expense')
      const candidates = (newT.categories || {})[dir] || []
      let hit = null
      if (oldCat) {
        hit = candidates.find((c) => (c.path || c.name) === (oldCat.path || oldCat.name)) ||
          candidates.find((c) => c.name === oldCat.name) || null
      } else if (oldPath) {
        const name = oldPath.split('/').pop()
        hit = candidates.find((c) => c.name === name) || null
      }
      it.categoryId = hit ? hit.id : null
      it.categoryName = hit ? (hit.path || hit.name) : null
    }
    const remapAcc = (id) => {
      if (!id) return null
      const old = oldT ? (oldT.accounts || []).find((a) => a.id === id) : null
      if (!old) return null
      const list = newT.accounts || []
      const byName = list.find((a) => a.name === old.name)
      if (byName) return byName.id
      const byTail = old.tailNo ? list.find((a) => a.tailNo && a.tailNo === old.tailNo) : null
      return byTail ? byTail.id : null
    }
    it.fromAccountId = remapAcc(it.fromAccountId)
    it.toAccountId = remapAcc(it.toAccountId)
    if (it.ownerUserId && !(newT.members || []).some((m) => m.userId === it.ownerUserId)) {
      it.ownerUserId = null
      it.ownerName = null
    }
    it.ledgerId = newLedgerId
    it.categoryName = it.categoryName || null
    // 换账本后旧账本的重复 / 上次忽略标记不再适用（服务端提交时仍会按目标账本去重）
    it.flags = (it.flags || []).filter((f) => f !== 'duplicate' && f !== 'prevSkipped')
    return computeItem(it, map, now)
  })
}

// 批量改类别：ref = { ledgerId, categoryId }；其他账本按同名（path→name）重映射，找不到置空
function batchSetCategory(items, keys, ref, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  const src = map[ref.ledgerId] || null
  const srcCats = src ? ((src.categories || {}).expense || []).concat((src.categories || {}).income || []) : []
  const srcCat = srcCats.find((c) => c.id === ref.categoryId) || null
  return (items || []).map((raw) => {
    if (!keySet.has(raw.externalKey)) return raw
    const it = cloneItem(raw)
    if (it.action !== 'expense' && it.action !== 'income') return raw
    const t = map[it.ledgerId] || null
    if (!srcCat || !t) { it.categoryId = null; it.categoryName = null; return computeItem(it, map, now) }
    if (it.ledgerId === ref.ledgerId) {
      it.categoryId = srcCat.id
      it.categoryName = srcCat.path || srcCat.name
    } else {
      const list = (t.categories || {})[it.action === 'income' ? 'income' : 'expense'] || []
      const hit = list.find((c) => (c.path || c.name) === (srcCat.path || srcCat.name)) ||
        list.find((c) => c.name === srcCat.name) || null
      it.categoryId = hit ? hit.id : null
      it.categoryName = hit ? (hit.path || hit.name) : null
    }
    return computeItem(it, map, now)
  })
}

// 批量改账户：ref = { ledgerId, accountId }，field = 'fromAccountId' | 'toAccountId'；其他账本按同名 / 尾号重映射
function batchSetAccount(items, keys, field, ref, targets, today) {
  const map = indexTargets(targets)
  const now = today || todayStr()
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  const src = map[ref.ledgerId] || null
  const srcAcc = src ? (src.accounts || []).find((a) => a.id === ref.accountId) : null
  return (items || []).map((raw) => {
    if (!keySet.has(raw.externalKey)) return raw
    const it = cloneItem(raw)
    const t = map[it.ledgerId] || null
    let id = null
    if (srcAcc && t) {
      if (it.ledgerId === ref.ledgerId) id = srcAcc.id
      else {
        const hit = (t.accounts || []).find((a) => a.name === srcAcc.name) ||
          (srcAcc.tailNo ? (t.accounts || []).find((a) => a.tailNo && a.tailNo === srcAcc.tailNo) : null)
        id = hit ? hit.id : null
      }
    }
    it[field] = id
    return computeItem(it, map, now)
  })
}

// ------------------------------------------------------------------ 入账载荷 / 记忆规则

// mapping: { [payMethodKey]: { accountId, prevAccountId?, remember, scope? } } → remember[]
// skipRules: [{ key, scope? }]（设为跳过时勾选记住的支付方式）→ ruleType='skip'，不带 targetId
// 仅非空 key 且勾选记住；scope='private' 仅保存人自己可见可用，其余为账本共享（shared）
function buildRemember(mapping, entryLedgerId, skipRules) {
  const out = []
  const seen = {}
  Object.keys(mapping || {}).forEach((key) => {
    const m = mapping[key]
    if (!m || !m.remember || !key || !m.accountId) return
    seen['account|' + key] = true
    out.push({
      ledgerId: entryLedgerId,
      ruleType: 'account',
      matchField: 'pay_method',
      matchKey: key,
      targetId: m.accountId,
      scope: m.scope === 'private' ? 'private' : 'shared'
    })
  })
  ;(skipRules || []).forEach((r) => {
    const key = r && r.key ? String(r.key).trim() : ''
    if (!key || seen['skip|' + key]) return
    seen['skip|' + key] = true
    out.push({
      ledgerId: entryLedgerId,
      ruleType: 'skip',
      matchField: 'pay_method',
      matchKey: key,
      scope: r.scope === 'private' ? 'private' : 'shared'
    })
  })
  return out
}

// 选中行里去重后的非空支付方式（用于「设为跳过并记住」）
function selectedPayMethods(items, keys) {
  const keySet = keys instanceof Set ? keys : new Set(keys || [])
  const seen = {}
  const out = []
  ;(items || []).forEach((it) => {
    if (!keySet.has(it.externalKey)) return
    const pm = String(it.payMethod || '').trim()
    if (!pm || seen[pm]) return
    seen[pm] = true
    out.push(pm)
  })
  return out
}

function commitItem(it) {
  return {
    ledgerId: it.ledgerId,
    externalKey: it.externalKey,
    externalNo: it.externalNo || null,
    action: it.included ? it.action : 'skip',
    date: it.date || null,
    amount: typeof it.amount === 'number' ? it.amount : null,
    categoryId: it.categoryId || null,
    fromAccountId: it.fromAccountId || null,
    toAccountId: it.toAccountId || null,
    ownerUserId: it.ownerUserId || null,
    remark: it.remark || null,
    refundOfKey: it.refundOfKey || null
  }
}

function buildCommitPayload(source, fileName, items, remember) {
  const body = {
    source,
    fileName: fileName || null,
    items: (items || []).map(commitItem)
  }
  if (remember && remember.length) body.remember = remember
  return body
}

// ------------------------------------------------------------------ 选项列表（picker 用）

function categoryOptions(target, direction) {
  const list = target ? ((target.categories || {})[direction] || []) : []
  const out = [{ id: '', label: '未选' }]
  list.forEach((c) => out.push({ id: c.id, label: c.path || c.name }))
  return out
}

function accountOptions(target) {
  const list = target ? (target.accounts || []) : []
  const out = [{ id: '', label: '未选' }]
  list.forEach((a) => out.push({ id: a.id, label: a.tailNo ? a.name + '(' + a.tailNo + ')' : a.name }))
  return out
}

// 归属人：[公共, ...成员]
function ownerOptions(target) {
  const out = [{ id: '__public__', label: '公共' }]
  ;((target && target.members) || []).forEach((m) => out.push({ id: m.userId, label: m.name }))
  return out
}

function ownerIndex(options, ownerId) {
  if (!ownerId) return 0
  const i = (options || []).findIndex((o) => o.id === ownerId)
  return i >= 0 ? i : 0
}

function indexOfId(options, id) {
  const i = (options || []).findIndex((o) => o.id === (id || ''))
  return i >= 0 ? i : 0
}

// 筛选区用：支付方式列表（含未注明，若存在）
function payMethodOptions(items) {
  const seen = {}
  const out = [{ value: '__all__', label: '全部支付方式' }]
  ;(items || []).forEach((it) => {
    const key = it.payMethod || ''
    if (seen[key]) return
    seen[key] = true
    out.push({ value: key, label: key || '未注明支付方式' })
  })
  return out
}

module.exports = {
  ACTION_LABEL,
  ACTION_ORDER,
  ISSUE_LABEL,
  FLAG_LABEL,
  todayStr,
  cloneItem,
  computeItem,
  normalizeItems,
  summarize,
  filterItems,
  activeChips,
  viewRow,
  viewRows,
  mapPayMethod,
  setInclude,
  batchSetOwner,
  changeLedger,
  batchSetCategory,
  batchSetAccount,
  buildRemember,
  selectedPayMethods,
  buildCommitPayload,
  categoryOptions,
  accountOptions,
  ownerOptions,
  ownerIndex,
  indexOfId,
  payMethodOptions,
  accountName,
  categoryPath,
  memberName
}
