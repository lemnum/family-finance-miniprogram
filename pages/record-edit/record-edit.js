const api = require('../../utils/api')
const fmt = require('../../utils/format')

const BASIC_TYPES = ['expense', 'income']
const ALL_TYPES = ['expense', 'income', 'refund', 'transfer', 'opening', 'adjustment']
const MORE_TYPES = [
  { value: 'refund', label: '退款', desc: '退回一笔支出，类别继承原支出' },
  { value: 'transfer', label: '调拨', desc: '账户间转账 / 外部转入（借入）' },
  { value: 'opening', label: '期初', desc: '设置账户的期初余额' },
  { value: 'adjustment', label: '调整', desc: '余额调增 / 调减，原因必填' }
]
const TRANSFER_KINDS = ['account_account', 'external_in']
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del']

function yesterday() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.getFullYear() + '-' + fmt.pad2(d.getMonth() + 1) + '-' + fmt.pad2(d.getDate())
}

function dateLabelOf(dateStr) {
  if (!dateStr) return '选择日期'
  if (dateStr === fmt.today()) return '今天'
  if (dateStr === yesterday()) return '昨天'
  const p = String(dateStr).split('-')
  if (p.length !== 3) return dateStr
  const y = String(new Date().getFullYear())
  return (p[0] === y ? '' : p[0] + '年') + Number(p[1]) + '月' + Number(p[2]) + '日'
}

// 类别树规范化：过滤停用节点，补齐颜色与首字
function normCats(nodes, parentColor) {
  const out = []
  ;(nodes || []).forEach((n) => {
    if (!n || n.status === 'disabled') return
    const color = n.color || parentColor || fmt.pickColor(n.name || '')
    const children = normCats(n.children, color)
    out.push({
      id: n.id,
      name: n.name,
      color,
      children,
      hasChildren: children.length > 0,
      initial: String(n.name || '?').slice(0, 1)
    })
  })
  return out
}

function findNode(nodes, id) {
  const list = nodes || []
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i]
  }
  return null
}

function findChain(nodes, id, trail) {
  const list = nodes || []
  const pre = trail || []
  for (let i = 0; i < list.length; i++) {
    const n = list[i]
    const next = pre.concat([n])
    if (n.id === id) return next
    if (n.hasChildren) {
      const r = findChain(n.children, id, next)
      if (r) return r
    }
  }
  return null
}

function buildLeafMap(tree) {
  const leafMap = {}
  const walk = (nodes, prefix) => {
    ;(nodes || []).forEach((n) => {
      const path = prefix ? prefix + ' / ' + n.name : n.name
      if (!n.hasChildren) {
        leafMap[n.id] = { id: n.id, name: n.name, color: n.color, path, initial: n.initial }
      } else {
        walk(n.children, path)
      }
    })
  }
  walk(tree, '')
  return leafMap
}

Page({
  data: {
    ledgerId: '',
    editing: false,
    logicalId: '',
    loaded: false,
    type: 'expense',
    typeLabel: '支出',
    isBasic: true,
    canWrite: true,
    archived: false,
    readonly: false,
    submitted: false,
    error: '',

    // 金额与日期
    amountStr: '',
    amountDisplay: '0.00',
    businessDate: '',
    dateLabel: '今天',
    dateMax: '',
    summaryText: '',
    keys: KEYS,

    // 类别
    catTree: { income: [], expense: [] },
    catLevelNodes: [],
    catCrumbs: [],
    recentCats: [],
    selectedCatId: '',
    selectedCatName: '',
    selectedCatColor: '',

    // 属性 chips
    accountChips: [],
    ownerChip: '公共支出',
    tagsChip: '标签',
    moreChip: '更多',
    noAccount: false,

    // 账户
    rawAccounts: [],
    fromAccountId: '',
    toAccountId: '',
    singleAccountId: '',
    accountField: '',
    accountPickList: [],
    showAccountSheet: false,

    // 归属人
    ownerOptions: [],
    ownerPickList: [],
    ownerUserId: '',
    showOwnerSheet: false,

    // 标签
    tags: [],
    selectedTagIds: [],
    showTagSheet: false,

    // 负债 / 本息 / 退款原单
    liabilities: [],
    liabilityPickList: [],
    liabilityId: '',
    principalYuan: '',
    interestYuan: '',
    showMoreSheet: false,
    expenseOptions: [],
    expensePickList: [],
    refundOfId: '',
    refundOfText: '',
    refundKeyword: '',
    showRefundSheet: false,

    // 调拨 / 期初调整
    transferKindIndex: 0,
    openingDir: 'in',

    // 备注与键盘
    remark: '',
    noteFocused: false,
    keyboardVisible: true,

    showMoreTypes: false,
    moreTypes: MORE_TYPES
  },

  onLoad(query) {
    const app = getApp()
    if (!app.globalData.token || !app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    const editing = !!query.logicalRecordId
    const type = ALL_TYPES.indexOf(query.type) >= 0 ? query.type : 'expense'
    this.refundOfValue = query.refundOf || ''
    this.presetLiabilityId = query.liabilityId || ''
    this._loadedRecord = false
    this._optionsLoaded = false
    this._ledgerLoaded = false
    this.setData({
      ledgerId: app.globalData.ledgerId,
      editing,
      logicalId: query.logicalRecordId || '',
      type,
      typeLabel: fmt.TYPE_LABEL[type] || type,
      isBasic: BASIC_TYPES.indexOf(type) >= 0,
      businessDate: fmt.today(),
      dateMax: fmt.today()
    })
    wx.setNavigationBarTitle({ title: editing ? '修改流水' : '记一笔' })
  },

  onShow() {
    if (!this.data.ledgerId) return
    if (!this._ledgerLoaded) {
      this._ledgerLoaded = true
      this.loadLedger()
    }
    if (!this._optionsLoaded) {
      this._optionsLoaded = true
      this.loadOptions().then(() => {
        if (this.data.editing && !this._loadedRecord) this.loadRecord()
      }).catch(() => {})
    }
  },

  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      this.setData({
        canWrite: (l.permissions || []).indexOf('record.write') >= 0,
        archived: l.status === 'archived'
      }, () => this.applyDerived())
    }).catch(() => {})
  },

  loadOptions() {
    const id = this.data.ledgerId
    return Promise.all([
      api.categories(id, true),
      api.accounts(id),
      api.tags(id),
      api.members(id, 'active'),
      api.liabilities(id),
      api.records(id, { businessType: 'expense', page: 1, size: 100, scope: 'effective' })
    ]).then(([cats, accounts, tags, members, liabs, exp]) => {
      const categories = cats || { income: [], expense: [] }
      const catTree = {
        income: normCats(categories.income),
        expense: normCats(categories.expense)
      }
      const rawAccounts = (accounts || []).filter((a) => a.status === 'active' && !a.hidden).map((a) => ({
        id: a.id,
        name: a.name,
        tailNo: a.tailNo || '',
        hidden: false,
        label: a.name + (a.tailNo ? '（' + a.tailNo + '）' : ''),
        balanceText: fmt.money(a.balance),
        sub: (a.tailNo ? '尾号 ' + a.tailNo + ' · ' : '') + '余额 ¥' + fmt.money(a.balance)
      }))
      const ownerOptions = [{ id: '', label: '公共支出', sub: '默认，不计入个人归属' }].concat(
        (members || []).map((m) => ({
          id: m.userId || m.id,
          label: m.nickname || m.username,
          sub: '成员'
        }))
      )
      const liabilities = (liabs || []).filter((l) => l.status === 'active').map((l) => ({
        id: l.id,
        name: l.name,
        sub: '剩余本金 ¥' + fmt.money(l.remainingPrincipal)
      }))
      const expenseOptions = ((exp && exp.items) || []).map((r) => {
        const title = r.categoryName || '未分类'
        const accText = r.fromAccount ? r.fromAccount.name : (r.toAccount ? r.toAccount.name : '')
        return {
          id: r.logicalRecordId || r.id,
          dateText: r.businessDate,
          title,
          amountText: '¥' + fmt.money(r.amount),
          accountText: accText,
          remark: r.remark || '',
          keyword: (r.businessDate + ' ' + title + ' ' + accText + ' ' + (r.remark || '')).toLowerCase()
        }
      }).filter((x) => x.id)

      this._rawTags = tags || []
      const patch = {
        catTree,
        rawAccounts,
        noAccount: rawAccounts.length === 0,
        ownerOptions,
        liabilities,
        expenseOptions,
        tags: this.buildTags(this.data.selectedTagIds)
      }
      if (this.presetLiabilityId && liabilities.some((l) => l.id === this.presetLiabilityId)) {
        patch.liabilityId = this.presetLiabilityId
        if (this.data.type === 'transfer') patch.transferKindIndex = 1
      }
      if (this.refundOfValue && !this.data.editing) {
        const ex = expenseOptions.find((x) => x.id === this.refundOfValue)
        if (ex) {
          patch.refundOfId = ex.id
          patch.refundOfText = this.expenseTextOf(ex)
        }
      }
      // 记忆上次使用的归属人（仅新建）；账户不记忆，默认取首个未隐藏账户（系统「余额」天然排第一）
      if (!this.data.editing) {
        let last = null
        try { last = wx.getStorageSync('ff_last:' + id + ':' + this.data.type) || null } catch (e) { last = null }
        if (last && last.ownerUserId && ownerOptions.some((o) => o.id === last.ownerUserId)) {
          patch.ownerUserId = last.ownerUserId
        }
        this.fillDefaultAccounts(patch, this.data.type, patch.transferKindIndex === undefined ? this.data.transferKindIndex : patch.transferKindIndex)
      }
      this.setData(patch, () => {
        this.buildCatView()
        if (this.refundOfValue && !this.data.editing && !this.data.refundOfText) {
          const ex = expenseOptions.find((x) => x.id === this.refundOfValue)
          if (ex) this.setData({ refundOfText: this.expenseTextOf(ex) })
        }
        this.applyDerived()
      })
    }).catch((err) => {
      this._optionsLoaded = false
      this.setData({ error: (err && err.message) || '加载选项失败' })
      throw err
    })
  },

  // ------------------------------------------------------------------ 类别网格

  buildCatView(targetId) {
    const d = this.data
    if (!d.isBasic) {
      this._catStacks = null
      this._leafMap = {}
      this.setData({ catLevelNodes: [], catCrumbs: [], recentCats: [], selectedCatName: d.selectedCatName || '' })
      return
    }
    const tree = (d.catTree && d.catTree[d.type]) || []
    const leafMap = buildLeafMap(tree)
    this._leafMap = leafMap
    const stacks = [tree]
    const crumbs = []
    if (targetId && leafMap[targetId]) {
      const chain = findChain(tree, targetId, [])
      if (chain && chain.length > 1) {
        for (let i = 0; i < chain.length - 1; i++) {
          crumbs.push(chain[i].name)
          stacks.push(chain[i].children)
        }
      }
    }
    this._catStacks = stacks
    this.setData({
      catLevelNodes: stacks[stacks.length - 1] || [],
      catCrumbs: crumbs,
      recentCats: this.readRecent(d.type)
    })
  },

  readRecent(direction) {
    const key = 'ff_recent_cats:' + this.data.ledgerId + ':' + direction
    let ids = []
    try { ids = wx.getStorageSync(key) || [] } catch (e) { ids = [] }
    const map = this._leafMap || {}
    const out = []
    ;(ids || []).forEach((id) => {
      if (map[id] && out.length < 4) out.push(map[id])
    })
    return out
  },

  pushRecent(direction, catId) {
    const key = 'ff_recent_cats:' + this.data.ledgerId + ':' + direction
    let ids = []
    try { ids = wx.getStorageSync(key) || [] } catch (e) { ids = [] }
    ids = [catId].concat((ids || []).filter((x) => x !== catId)).slice(0, 8)
    try { wx.setStorageSync(key, ids) } catch (e) {}
  },

  enterCategory(e) {
    const id = e.currentTarget.dataset.id
    const stacks = this._catStacks || []
    const cur = stacks[stacks.length - 1] || []
    const node = findNode(cur, id)
    if (!node) {
      const leaf = this._leafMap && this._leafMap[id]
      if (leaf) this.selectCategory(leaf)
      return
    }
    if (node.hasChildren) {
      stacks.push(node.children)
      this._catStacks = stacks
      this.setData({ catLevelNodes: node.children, catCrumbs: this.data.catCrumbs.concat([node.name]) })
      return
    }
    const prefix = this.data.catCrumbs.length ? this.data.catCrumbs.join(' / ') + ' / ' : ''
    this.selectCategory({ id: node.id, name: node.name, color: node.color, path: prefix + node.name })
  },

  selectCategory(leaf) {
    this.setData({
      selectedCatId: leaf.id,
      selectedCatName: leaf.name,
      selectedCatColor: leaf.color,
      error: ''
    }, () => this.applyDerived())
  },

  catCrumb(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const stacks = this._catStacks || []
    if (stacks.length <= 1) return
    const target = idx < 0 ? 0 : idx + 1
    this._catStacks = stacks.slice(0, target + 1)
    const crumbs = this.data.catCrumbs.slice(0, idx < 0 ? 0 : idx + 1)
    this.setData({
      catLevelNodes: this._catStacks[this._catStacks.length - 1] || [],
      catCrumbs: crumbs
    })
  },

  // ------------------------------------------------------------------ 类型切换

  fillDefaultAccounts(patch, type, transferKindIndex) {
    const list = patch.rawAccounts || this.data.rawAccounts || []
    const first = list.length ? list[0].id : ''
    if (!first) return
    if (type === 'expense') {
      if (!this.data.fromAccountId) patch.fromAccountId = first
    } else if (type === 'income') {
      if (!this.data.toAccountId) patch.toAccountId = first
    } else if (type === 'transfer') {
      if (transferKindIndex === 1) {
        if (!this.data.toAccountId) patch.toAccountId = first
      } else if (!this.data.fromAccountId) {
        patch.fromAccountId = first
      }
    } else if (type === 'opening' || type === 'adjustment') {
      if (!this.data.singleAccountId) patch.singleAccountId = first
    }
  },

  switchType(e) {
    if (this.data.editing) return
    const t = e.currentTarget.dataset.type
    if (t === this.data.type) return
    this.setType(t)
  },

  setType(t) {
    if (this.data.editing) return
    const isBasic = BASIC_TYPES.indexOf(t) >= 0
    const patch = {
      type: t,
      typeLabel: fmt.TYPE_LABEL[t] || t,
      isBasic,
      selectedCatId: '',
      selectedCatName: '',
      selectedCatColor: '',
      showMoreTypes: false,
      error: ''
    }
    if (t !== 'expense') {
      patch.principalYuan = ''
      patch.interestYuan = ''
      if (t !== 'transfer') patch.liabilityId = ''
    }
    if (t === 'transfer' && this.data.transferKindIndex !== 0 && this.data.transferKindIndex !== 1) {
      patch.transferKindIndex = 0
    }
    const kindIndex = patch.transferKindIndex === undefined ? this.data.transferKindIndex : patch.transferKindIndex
    this.fillDefaultAccounts(patch, t, kindIndex)
    this.setData(patch, () => {
      this.buildCatView()
      this.applyDerived()
    })
  },

  openMoreTypes() {
    if (this.data.editing) return
    this.setData({ showMoreTypes: true })
  },

  closeMoreTypes() {
    this.setData({ showMoreTypes: false })
  },

  chooseMoreType(e) {
    const value = e.currentTarget.dataset.value
    this.setType(value)
  },

  // ------------------------------------------------------------------ 数字键盘

  onKey(e) {
    const k = String(e.currentTarget.dataset.key || '')
    let s = this.data.amountStr || ''
    if (k === 'del') {
      s = s.slice(0, -1)
    } else if (k === '.') {
      if (s.indexOf('.') >= 0) return
      s = s === '' ? '0.' : s + '.'
    } else if (k >= '0' && k <= '9') {
      if (s.indexOf('.') >= 0) {
        const dec = s.split('.')[1] || ''
        if (dec.length >= 2) return
        s = s + k
      } else if (s === '' || s === '0') {
        s = k === '0' ? '0' : k
      } else {
        if (s.length >= 8) {
          wx.showToast({ title: '整数位最多 8 位', icon: 'none' })
          return
        }
        s = s + k
      }
    } else {
      return
    }
    this.setData({ amountStr: s, amountDisplay: s || '0.00', error: '' })
  },

  onDateChange(e) {
    this.setData({ businessDate: e.detail.value, error: '' }, () => this.applyDerived())
  },

  setTransferKind(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const patch = { transferKindIndex: idx, error: '' }
    this.fillDefaultAccounts(patch, 'transfer', idx)
    this.setData(patch, () => this.applyDerived())
  },

  setOpeningDir(e) {
    this.setData({ openingDir: e.currentTarget.dataset.dir }, () => this.applyDerived())
  },

  // ------------------------------------------------------------------ 账户 / 归属 / 标签 / 负债

  openAccountSheet(e) {
    const field = e.currentTarget.dataset.field
    const d = this.data
    if (!d.rawAccounts || d.rawAccounts.length === 0) {
      wx.showToast({ title: '没有可用账户，请先到资产账户新增、启用或取消隐藏', icon: 'none' })
      return
    }
    const selectedId = field === 'from' ? d.fromAccountId : (field === 'to' ? d.toAccountId : d.singleAccountId)
    const list = []
    ;(d.rawAccounts || []).forEach((a) => {
      if (a.hidden) return
      list.push({ id: a.id, label: a.label, sub: '余额 ¥' + a.balanceText, active: a.id === selectedId })
    })
    this.setData({ accountField: field, accountPickList: list, showAccountSheet: true })
  },

  closeAccountSheet() {
    this.setData({ showAccountSheet: false })
  },

  chooseAccount(e) {
    const id = e.currentTarget.dataset.id || ''
    const field = this.data.accountField
    const patch = { showAccountSheet: false, error: '' }
    if (field === 'from') patch.fromAccountId = id
    else if (field === 'to') patch.toAccountId = id
    else patch.singleAccountId = id
    this.setData(patch, () => this.applyDerived())
  },

  openOwnerSheet() {
    const cur = this.data.ownerUserId || ''
    this.setData({
      showOwnerSheet: true,
      ownerPickList: (this.data.ownerOptions || []).map((o) => Object.assign({}, o, { active: o.id === cur }))
    })
  },

  closeOwnerSheet() {
    this.setData({ showOwnerSheet: false })
  },

  chooseOwner(e) {
    const id = e.currentTarget.dataset.id || ''
    this.setData({ ownerUserId: id, showOwnerSheet: false }, () => this.applyDerived())
  },

  openTagSheet() {
    this.setData({ showTagSheet: true })
  },

  closeTagSheet() {
    this.setData({ showTagSheet: false })
  },

  buildTags(selected) {
    const set = selected || []
    return (this._rawTags || []).map((t) => ({
      id: t.id,
      name: t.name,
      checked: set.indexOf(t.id) >= 0
    }))
  },

  toggleTag(e) {
    const id = e.currentTarget.dataset.id
    const sel = (this.data.selectedTagIds || []).slice()
    const i = sel.indexOf(id)
    if (i >= 0) {
      sel.splice(i, 1)
    } else {
      if (sel.length >= 10) {
        wx.showToast({ title: '最多选 10 个标签', icon: 'none' })
        return
      }
      sel.push(id)
    }
    this.setData({ selectedTagIds: sel, tags: this.buildTags(sel) }, () => this.applyDerived())
  },

  openMoreSheet() {
    const d = this.data
    if (d.type !== 'expense' && !(d.type === 'transfer' && d.transferKindIndex === 1)) return
    this.setData({ showMoreSheet: true, liabilityPickList: this.buildLiabilityPickList() })
  },

  closeMoreSheet() {
    this.setData({ showMoreSheet: false })
  },

  buildLiabilityPickList() {
    const d = this.data
    const out = [{
      id: '',
      label: '不涉及负债',
      sub: d.type === 'expense' ? '整笔按支出记' : '仅增加账户资产',
      active: !d.liabilityId
    }]
    ;(d.liabilities || []).forEach((l) => {
      out.push({ id: l.id, label: l.name, sub: l.sub, active: l.id === d.liabilityId })
    })
    return out
  },

  chooseLiability(e) {
    const id = e.currentTarget.dataset.id || ''
    this.setData({ liabilityId: id }, () => {
      this.setData({ liabilityPickList: this.buildLiabilityPickList() })
      this.applyDerived()
    })
  },

  onPrincipalInput(e) {
    this.setData({ principalYuan: e.detail.value, error: '' })
  },

  onInterestInput(e) {
    this.setData({ interestYuan: e.detail.value, error: '' })
  },

  // ------------------------------------------------------------------ 退款原单

  expenseTextOf(ex) {
    return ex.dateText + ' · ' + ex.title + ' ' + ex.amountText
  },

  buildRefundPickList(keyword) {
    const kw = String(keyword || '').trim().toLowerCase()
    return (this.data.expenseOptions || [])
      .filter((x) => !kw || x.keyword.indexOf(kw) >= 0)
      .map((x) => Object.assign({}, x, { active: x.id === this.data.refundOfId }))
  },

  openRefundSheet() {
    this.setData({
      showRefundSheet: true,
      refundKeyword: '',
      expensePickList: this.buildRefundPickList('')
    })
  },

  closeRefundSheet() {
    this.setData({ showRefundSheet: false })
  },

  onRefundKeyword(e) {
    const kw = e.detail.value
    this.setData({ refundKeyword: kw, expensePickList: this.buildRefundPickList(kw) })
  },

  chooseRefund(e) {
    const id = e.currentTarget.dataset.id
    const ex = (this.data.expenseOptions || []).find((x) => x.id === id)
    if (!ex) return
    this.setData({
      refundOfId: id,
      refundOfText: this.expenseTextOf(ex),
      showRefundSheet: false,
      error: ''
    }, () => this.applyDerived())
  },

  // ------------------------------------------------------------------ 备注

  onRemarkInput(e) {
    this.setData({ remark: e.detail.value, error: '' })
  },

  onNoteFocus() {
    this.setData({ noteFocused: true, keyboardVisible: false })
  },

  onNoteBlur() {
    this.setData({ noteFocused: false, keyboardVisible: true })
  },

  closeNote() {
    if (wx.hideKeyboard) wx.hideKeyboard()
    this.setData({ noteFocused: false, keyboardVisible: true })
  },

  // ------------------------------------------------------------------ 派生展示字段

  applyDerived() {
    const d = this.data
    const accById = {}
    ;(d.rawAccounts || []).forEach((a) => { accById[a.id] = a })
    const nameOf = (id) => (id && accById[id] ? accById[id].name : '')
    const fromName = nameOf(d.fromAccountId)
    const toName = nameOf(d.toAccountId)
    const singleName = nameOf(d.singleAccountId)
    const accountChips = []
    let accountSummary = ''
    if (d.type === 'expense') {
      accountChips.push({ field: 'from', text: fromName ? '账户 ' + fromName : '付款账户' })
      accountSummary = fromName
    } else if (d.type === 'income') {
      accountChips.push({ field: 'to', text: toName ? '账户 ' + toName : '收款账户' })
      accountSummary = toName
    } else if (d.type === 'refund') {
      accountChips.push({ field: 'to', text: toName ? '退到 ' + toName : '退款入账 · 默认原账户' })
    } else if (d.type === 'transfer') {
      if (d.transferKindIndex === 0) {
        accountChips.push({ field: 'from', text: fromName ? '转出 ' + fromName : '转出账户' })
        accountChips.push({ field: 'to', text: toName ? '转入 ' + toName : '转入账户' })
        accountSummary = fromName ? fromName + ' → ' + (toName || '?') : ''
      } else {
        accountChips.push({ field: 'to', text: toName ? '转入 ' + toName : '转入账户' })
        accountSummary = toName
      }
    } else {
      accountChips.push({ field: 'single', text: singleName ? '账户 ' + singleName : '选择账户' })
      accountSummary = singleName
    }
    const owner = (d.ownerOptions || []).find((o) => o.id === (d.ownerUserId || ''))
    const ownerChip = owner ? owner.label : '公共支出'
    const tagCount = (d.selectedTagIds || []).length
    const tagsChip = tagCount > 0 ? '标签 ' + tagCount : '标签'
    let moreChip = '更多'
    if (d.liabilityId) {
      const l = (d.liabilities || []).find((x) => x.id === d.liabilityId)
      moreChip = l ? '负债 · ' + l.name : '更多 · 负债'
    }
    const parts = []
    if (d.isBasic) {
      parts.push(d.selectedCatName || (d.type === 'expense' ? '选支出类别' : '选收入类别'))
    } else {
      parts.push(d.typeLabel)
    }
    if (accountSummary) parts.push(accountSummary)
    parts.push(dateLabelOf(d.businessDate))
    this.setData({
      accountChips,
      ownerChip,
      tagsChip,
      moreChip,
      summaryText: parts.join(' · '),
      dateLabel: dateLabelOf(d.businessDate),
      amountDisplay: d.amountStr || '0.00',
      readonly: !!d.archived || (!d.canWrite && !d.editing)
    })
  },

  // ------------------------------------------------------------------ 编辑态加载

  loadRecord() {
    this._loadedRecord = true
    api.recordDetail(this.data.ledgerId, this.data.logicalId).then((detail) => {
      const eff = detail.effective
      if (!eff) {
        this._loadedRecord = false
        this.setData({ error: '该逻辑单已无当前有效记录（已删除），无法修改' })
        return
      }
      const type = eff.businessType
      const isBasic = BASIC_TYPES.indexOf(type) >= 0
      const fromId = eff.fromAccount ? eff.fromAccount.id : ''
      const toId = eff.toAccount ? eff.toAccount.id : ''
      const singleId = toId || fromId
      const selectedTagIds = (eff.tags || []).map((t) => t.id)
      let refundOfId = this.data.refundOfId
      let refundOfText = ''
      if (eff.refundOf) {
        refundOfId = eff.refundOf
        const ex = (this.data.expenseOptions || []).find((x) => x.id === eff.refundOf)
        refundOfText = ex ? this.expenseTextOf(ex) : ('原支出单号 ' + eff.refundOf)
      }
      let catName = ''
      let catColor = ''
      if (isBasic && eff.categoryId) {
        const leafMap = buildLeafMap((this.data.catTree && this.data.catTree[type]) || [])
        const leaf = leafMap[eff.categoryId]
        if (leaf) {
          catName = leaf.name
          catColor = leaf.color
        }
      }
      // 原流水若挂在已隐藏/停用账户上，补一条仅用于展示的账户项（不可在候选里选）
      const rawAccounts = (this.data.rawAccounts || []).slice()
      const addDisplayAccount = (acc) => {
        if (!acc || !acc.id || rawAccounts.some((a) => a.id === acc.id)) return
        rawAccounts.push({
          id: acc.id,
          name: acc.name || '',
          tailNo: acc.tailNo || '',
          hidden: true,
          label: (acc.name || '') + '（不可用）',
          balanceText: '—',
          sub: '已隐藏或停用'
        })
      }
      addDisplayAccount(eff.fromAccount)
      addDisplayAccount(eff.toAccount)
      const patch = {
        type,
        rawAccounts,
        typeLabel: fmt.TYPE_LABEL[type] || type,
        isBasic,
        amountStr: fmt.fenToYuan(eff.amount),
        businessDate: eff.businessDate,
        remark: eff.remark || '',
        selectedTagIds,
        tags: this.buildTags(selectedTagIds),
        ownerUserId: eff.ownerUserId || '',
        liabilityId: eff.liabilityId || '',
        principalYuan: eff.principalAmount === null || eff.principalAmount === undefined ? '' : fmt.fenToYuan(eff.principalAmount),
        interestYuan: eff.interestAmount === null || eff.interestAmount === undefined ? '' : fmt.fenToYuan(eff.interestAmount),
        fromAccountId: fromId,
        toAccountId: toId,
        singleAccountId: singleId,
        openingDir: toId ? 'in' : 'out',
        transferKindIndex: eff.transferKind === 'external_in' ? 1 : 0,
        refundOfId,
        refundOfText,
        selectedCatId: isBasic ? (eff.categoryId || '') : '',
        selectedCatName: catName,
        selectedCatColor: catColor,
        error: ''
      }
      this.setData(patch, () => {
        this.buildCatView(isBasic ? eff.categoryId : '')
        this.applyDerived()
      })
    }).catch((err) => {
      this._loadedRecord = false
      this.setData({ error: (err && err.message) || '加载原记录失败' })
    })
  },

  // ------------------------------------------------------------------ 校验与保存

  fail(msg) {
    this.setData({ error: msg, submitted: false })
  },

  addOwnerAndTags(body) {
    if (this.data.ownerUserId) body.ownerUserId = this.data.ownerUserId
    body.tagIds = (this.data.selectedTagIds || []).slice()
  },

  saveDefaults() {
    const d = this.data
    try {
      wx.setStorageSync('ff_last:' + d.ledgerId + ':' + d.type, {
        fromAccountId: d.fromAccountId || '',
        toAccountId: d.toAccountId || '',
        singleAccountId: d.singleAccountId || '',
        ownerUserId: d.ownerUserId || ''
      })
    } catch (e) {}
  },

  submit() {
    this.doSave(false)
  },

  saveAnother() {
    this.doSave(true)
  },

  doSave(again) {
    if (this.data.submitted) return
    const d = this.data
    if (d.readonly) return this.fail('当前不可写入')
    if (!d.amountStr) return this.fail('请输入金额')
    if (!d.editing && (!d.rawAccounts || d.rawAccounts.length === 0)) {
      return this.fail('当前没有可用账户，请先到「资产账户」新增、启用或取消隐藏账户')
    }
    // 允许末尾小数点未补零（如「35.」按 35 元处理）
    const amtText = d.amountStr.charAt(d.amountStr.length - 1) === '.'
      ? d.amountStr.slice(0, -1)
      : d.amountStr
    const fen = fmt.positiveFen(amtText)
    if (isNaN(fen)) return this.fail('金额需大于 0，最多两位小数')
    if (!d.businessDate) return this.fail('请选择业务日期')
    const remark = (d.remark || '').trim()
    if (d.type === 'adjustment' && !remark) return this.fail('余额调整必须填写原因（备注）')
    const body = { businessType: d.type, amount: fen, businessDate: d.businessDate }
    if (remark) body.remark = remark

    if (d.type === 'expense') {
      if (!d.selectedCatId) return this.fail('请选择支出类别')
      if (!d.fromAccountId) return this.fail('请选择付款账户')
      body.categoryId = d.selectedCatId
      body.fromAccountId = d.fromAccountId
      if (d.liabilityId) {
        const pHas = (d.principalYuan || '').trim() !== ''
        const iHas = (d.interestYuan || '').trim() !== ''
        if (!pHas && !iHas) return this.fail('关联负债时请至少填写本金或利息一项；不记负债请选择「不涉及负债」（整笔按支出）')
        body.liabilityId = d.liabilityId
        if (pHas) {
          const p = fmt.yuanToFen(d.principalYuan)
          if (isNaN(p) || p < 0) return this.fail('本金格式不正确')
          body.principalAmount = p
        }
        if (iHas) {
          const it = fmt.yuanToFen(d.interestYuan)
          if (isNaN(it) || it < 0) return this.fail('利息格式不正确')
          body.interestAmount = it
        }
        if (pHas && iHas && body.principalAmount + body.interestAmount !== fen) {
          return this.fail('本金 + 利息需等于金额；也可只填一项由系统推导')
        }
      }
      this.addOwnerAndTags(body)
    } else if (d.type === 'income') {
      if (!d.selectedCatId) return this.fail('请选择收入类别')
      if (!d.toAccountId) return this.fail('请选择收款账户')
      body.categoryId = d.selectedCatId
      body.toAccountId = d.toAccountId
      this.addOwnerAndTags(body)
    } else if (d.type === 'refund') {
      if (!d.refundOfId) return this.fail('请选择要退款的原支出')
      body.refundOf = d.refundOfId
      if (d.toAccountId) body.toAccountId = d.toAccountId
      if (d.editing) this.addOwnerAndTags(body)
    } else if (d.type === 'transfer') {
      const kind = TRANSFER_KINDS[d.transferKindIndex] || 'account_account'
      body.transferKind = kind
      if (!d.toAccountId) return this.fail('请选择转入账户')
      body.toAccountId = d.toAccountId
      if (kind === 'account_account') {
        if (!d.fromAccountId) return this.fail('请选择转出账户')
        if (d.fromAccountId === d.toAccountId) return this.fail('转出与转入账户不能相同')
        body.fromAccountId = d.fromAccountId
      } else if (d.liabilityId) {
        body.liabilityId = d.liabilityId
      }
      this.addOwnerAndTags(body)
    } else if (d.type === 'opening' || d.type === 'adjustment') {
      if (!d.singleAccountId) return this.fail('请选择账户')
      if (d.type === 'opening') body.openingKind = 'account'
      if (d.openingDir === 'in') body.toAccountId = d.singleAccountId
      else body.fromAccountId = d.singleAccountId
      this.addOwnerAndTags(body)
    } else {
      return this.fail('未知的业务类型')
    }
    if (!d.canWrite && !d.editing) return this.fail('当前账号没有记账权限')

    this.setData({ submitted: true, error: '' })
    const req = d.editing
      ? api.updateRecord(d.ledgerId, d.logicalId, body)
      : api.createRecord(d.ledgerId, body)
    req.then((res) => {
      if (d.editing) {
        const shifted = res && res.periodShifted
        wx.showModal({
          title: '修改成功',
          content: shifted
            ? '已生成冲红 + 更正两条记录（跨期改期：原月份冲红抵消，新月份记入新日期）'
            : '已生成冲红 + 更正两条记录，历史链保留可审计',
          showCancel: false,
          success: () => this.goBack()
        })
        return
      }
      this.saveDefaults()
      if (d.isBasic && d.selectedCatId) this.pushRecent(d.type, d.selectedCatId)
      if (again) {
        wx.showToast({ title: '已记一笔', icon: 'success', duration: 600 })
        this.setData({
          amountStr: '',
          amountDisplay: '0.00',
          selectedCatId: '',
          selectedCatName: '',
          selectedCatColor: '',
          remark: '',
          error: '',
          submitted: false
        }, () => {
          this.buildCatView()
          this.applyDerived()
        })
        return
      }
      wx.showToast({ title: '已记一笔', icon: 'success' })
      setTimeout(() => this.goBack(), 400)
    }).catch((err) => {
      this.setData({ error: (err && err.message) || '保存失败', submitted: false })
    })
  },

  doDelete() {
    if (!this.data.editing) return
    fmt.confirmThen('删除流水', '删除将追加一条冲红记录（金额取反），历史保留可审计；原支出存在有效退款时需先处理退款。', () => {
      api.deleteRecord(this.data.ledgerId, this.data.logicalId).then(() => {
        wx.showToast({ title: '已删除', icon: 'success' })
        setTimeout(() => this.goBack(), 400)
      }).catch(fmt.toastError)
    })
  },

  goBack() {
    const pages = getCurrentPages()
    if (pages.length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/pages/index/index' })
  }
})
