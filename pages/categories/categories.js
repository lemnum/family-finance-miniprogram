const api = require('../../utils/api')
const fmt = require('../../utils/format')

Page({
  data: {
    ledgerId: '',
    canCat: false,
    canTag: false,
    archived: false,
    direction: 'expense',
    rawCategories: { income: [], expense: [] },
    catRows: [],
    parentLabels: ['无父级（一级类别）'],
    parentIds: [''],
    parentIndex: 0,
    templates: [],
    templateLabels: ['选择模板'],
    templateIndex: 0,
    newCat: { name: '', color: '', sortOrder: '' },
    newTag: { name: '', color: '' },
    editCat: { id: '', name: '', color: '', sortOrder: '' },
    editTag: { id: '', name: '', color: '' },
    templatePreview: null,
    tags: [],
    error: ''
  },
  onShow() {
    const app = getApp()
    if (!app.globalData.token) {
      wx.reLaunch({ url: '/pages/login/login' })
      return
    }
    if (!app.globalData.ledgerId) {
      wx.reLaunch({ url: '/pages/index/index' })
      return
    }
    this.setData({ ledgerId: app.globalData.ledgerId })
    this.loadLedger()
    this.loadAll()
  },
  loadLedger() {
    api.ledger(this.data.ledgerId).then((l) => {
      const perms = l.permissions || []
      this.setData({
        canCat: perms.indexOf('category.write') >= 0,
        canTag: perms.indexOf('tag.write') >= 0,
        archived: l.status === 'archived'
      })
    }).catch(() => {})
  },
  loadAll() {
    const id = this.data.ledgerId
    api.categories(id, true).then((cats) => {
      const normalized = cats || { income: [], expense: [] }
      this.setData({ rawCategories: normalized })
      this.buildCatRows()
    }).catch(fmt.toastError)
    api.tags(id).then((tags) => {
      const rows = (tags || []).map((t) => ({ id: t.id, name: t.name, color: t.color || '' }))
      this.setData({ tags: rows })
    }).catch(fmt.toastError)
    api.categoryTemplates().then((list) => {
      const tpls = list || []
      this.setData({
        templates: tpls,
        templateLabels: ['选择模板'].concat(tpls.map((t) => t.templateName + '（' + t.categoryCount + ' 类）'))
      })
    }).catch(() => {})
  },
  buildCatRows() {
    const dir = this.data.direction
    const tree = (this.data.rawCategories || {})[dir] || []
    const flat = fmt.flattenAll(tree, 0, '', [])
    const rows = flat.map((n) => ({
      id: n.id,
      name: n.name,
      depth: n.depth,
      indent: n.depth * 28 + 'rpx',
      color: n.color || '',
      sortOrder: n.sortOrder === null || n.sortOrder === undefined ? 0 : n.sortOrder,
      status: n.status,
      statusText: n.status === 'disabled' ? '已停用' : '启用'
    }))
    // 父级候选：本方向未停用节点
    const parents = []
    const walk = (nodes, depth) => {
      ;(nodes || []).forEach((n) => {
        if (n.status !== 'disabled') parents.push({ id: n.id, label: '　'.repeat(depth) + n.name })
        walk(n.children || [], depth + 1)
      })
    }
    walk(tree, 0)
    this.setData({
      catRows: rows,
      parentLabels: ['无父级（一级类别）'].concat(parents.map((p) => p.label)),
      parentIds: [''].concat(parents.map((p) => p.id)),
      parentIndex: 0
    })
  },
  switchDirection(e) {
    const direction = e.currentTarget.dataset.direction
    if (direction === this.data.direction) return
    this.setData({ direction })
    this.buildCatRows()
  },
  onNewCatInput(e) {
    this.setData({ ['newCat.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  onParentChange(e) {
    this.setData({ parentIndex: Number(e.detail.value) })
  },
  addCategory() {
    const n = this.data.newCat
    const name = (n.name || '').trim()
    if (!name) return this.setData({ error: '请输入类别名称' })
    const body = {
      direction: this.data.direction,
      parentId: this.data.parentIds[this.data.parentIndex] || null,
      name
    }
    if ((n.color || '').trim()) body.color = n.color.trim()
    if ((n.sortOrder || '').trim() !== '') {
      const so = parseInt(n.sortOrder, 10)
      if (isNaN(so)) return this.setData({ error: '排序需为整数' })
      body.sortOrder = so
    }
    api.createCategory(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '已添加', icon: 'success' })
      this.setData({ newCat: { name: '', color: '', sortOrder: '' }, error: '' })
      this.reloadCategories()
    }).catch((err) => this.setData({ error: err.message || '添加失败' }))
  },
  reloadCategories() {
    api.categories(this.data.ledgerId, true).then((cats) => {
      this.setData({ rawCategories: cats || { income: [], expense: [] } })
      this.buildCatRows()
    }).catch(fmt.toastError)
  },
  renameCategory(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '重命名类别',
      editable: true,
      content: name,
      placeholderText: '输入新名称（≤32 字）',
      success: (r) => {
        if (!r.confirm) return
        const nn = (r.content || '').trim()
        if (!nn || nn === name) return
        api.patchCategory(this.data.ledgerId, id, { name: nn }).then(() => {
          wx.showToast({ title: '已重命名', icon: 'success' })
          this.reloadCategories()
        }).catch(fmt.toastError)
      }
    })
  },
  startEditCat(e) {
    const id = e.currentTarget.dataset.id
    const row = this.data.catRows.find((r) => r.id === id)
    if (!row) return
    this.setData({
      editCat: { id, name: row.name || '', color: row.color || '', sortOrder: String(row.sortOrder || 0) },
      error: ''
    })
  },
  cancelEditCat() {
    this.setData({ editCat: { id: '', name: '', color: '', sortOrder: '' } })
  },
  onEditCatInput(e) {
    this.setData({ ['editCat.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  saveEditCat() {
    const ec = this.data.editCat
    if (!ec.id) return
    const name = (ec.name || '').trim()
    if (!name) return this.setData({ error: '请输入类别名称' })
    const soTxt = (ec.sortOrder || '').trim()
    let so = 0
    if (soTxt !== '') {
      so = parseInt(soTxt, 10)
      if (isNaN(so)) return this.setData({ error: '排序需为整数' })
    }
    const body = { name, color: (ec.color || '').trim() || null, sortOrder: so }
    api.patchCategory(this.data.ledgerId, ec.id, body).then(() => {
      wx.showToast({ title: '类别已更新', icon: 'success' })
      this.cancelEditCat()
      this.reloadCategories()
    }).catch((err) => this.setData({ error: err.message || '保存失败' }))
  },
  toggleCategory(e) {
    const id = e.currentTarget.dataset.id
    const status = e.currentTarget.dataset.status
    const next = status === 'disabled' ? 'active' : 'disabled'
    api.patchCategory(this.data.ledgerId, id, { status: next }).then(() => {
      wx.showToast({ title: next === 'disabled' ? '已停用' : '已启用', icon: 'none' })
      this.reloadCategories()
    }).catch(fmt.toastError)
  },
  onTemplateChange(e) {
    const idx = Number(e.detail.value)
    this.setData({ templateIndex: idx, templatePreview: null })
    const tpl = this.data.templates[idx - 1]
    if (!tpl) return
    api.categoryTemplate(tpl.templateKey).then((d) => {
      const flatten = (nodes, out) => {
        ;(nodes || []).forEach((n) => {
          out.push((n.children && n.children.length ? '▸ ' : '· ') + n.name)
          if (n.children && n.children.length) flatten(n.children, out)
        })
        return out
      }
      const income = flatten((d && d.income) || [], [])
      const expense = flatten((d && d.expense) || [], [])
      this.setData({
        templatePreview: {
          key: tpl.templateKey,
          name: (d && d.templateName) || tpl.templateName,
          incomeText: income.join('、') || '无',
          expenseText: expense.join('、') || '无',
          incomeCount: income.length,
          expenseCount: expense.length
        }
      })
    }).catch(() => this.setData({ templatePreview: null }))
  },
  applyTemplate() {
    const tpl = this.data.templates[this.data.templateIndex - 1]
    if (!tpl) return this.setData({ error: '请选择要套用的模板' })
    api.applyTemplate(this.data.ledgerId, tpl.templateKey).then((res) => {
      wx.showToast({ title: '新增 ' + res.created + ' 类，跳过 ' + res.skipped, icon: 'none' })
      this.reloadCategories()
    }).catch((err) => this.setData({ error: err.message || '套用失败' }))
  },
  onNewTagInput(e) {
    this.setData({ ['newTag.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  addTag() {
    const t = this.data.newTag
    const name = (t.name || '').trim()
    if (!name) return this.setData({ error: '请输入标签名称' })
    const body = { name }
    if ((t.color || '').trim()) body.color = t.color.trim()
    api.createTag(this.data.ledgerId, body).then(() => {
      wx.showToast({ title: '已添加', icon: 'success' })
      this.setData({ newTag: { name: '', color: '' }, error: '' })
      this.reloadTags()
    }).catch((err) => this.setData({ error: err.message || '添加失败' }))
  },
  reloadTags() {
    api.tags(this.data.ledgerId).then((tags) => {
      this.setData({ tags: (tags || []).map((t) => ({ id: t.id, name: t.name, color: t.color || '' })) })
    }).catch(fmt.toastError)
  },
  renameTag(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    wx.showModal({
      title: '重命名标签',
      editable: true,
      content: name,
      placeholderText: '输入新名称（≤24 字）',
      success: (r) => {
        if (!r.confirm) return
        const nn = (r.content || '').trim()
        if (!nn || nn === name) return
        api.patchTag(this.data.ledgerId, id, { name: nn }).then(() => {
          wx.showToast({ title: '已重命名', icon: 'success' })
          this.reloadTags()
        }).catch(fmt.toastError)
      }
    })
  },
  startEditTag(e) {
    const id = e.currentTarget.dataset.id
    const row = this.data.tags.find((t) => t.id === id)
    if (!row) return
    this.setData({ editTag: { id, name: row.name || '', color: row.color || '' }, error: '' })
  },
  cancelEditTag() {
    this.setData({ editTag: { id: '', name: '', color: '' } })
  },
  onEditTagInput(e) {
    this.setData({ ['editTag.' + e.currentTarget.dataset.key]: e.detail.value, error: '' })
  },
  saveEditTag() {
    const et = this.data.editTag
    if (!et.id) return
    const name = (et.name || '').trim()
    if (!name) return this.setData({ error: '请输入标签名称' })
    api.patchTag(this.data.ledgerId, et.id, { name, color: (et.color || '').trim() || null }).then(() => {
      wx.showToast({ title: '标签已更新', icon: 'success' })
      this.cancelEditTag()
      this.reloadTags()
    }).catch((err) => this.setData({ error: err.message || '保存失败' }))
  },
  deleteTag(e) {
    const id = e.currentTarget.dataset.id
    const name = e.currentTarget.dataset.name
    fmt.confirmThen('删除标签', '确认删除标签「' + name + '」？历史流水的标签快照不受影响。', () => {
      api.deleteTag(this.data.ledgerId, id).then(() => {
        wx.showToast({ title: '已删除', icon: 'success' })
        this.reloadTags()
      }).catch(fmt.toastError)
    })
  }
})
