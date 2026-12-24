// 账本展示口径统一：首页 sheet / 「我的」/ 账本管理页 共用同一套角色与状态文案

function roleText(ledger) {
  if (!ledger) return ''
  if (ledger.isOwner) return '创建者'
  return ledger.myRoleCode === 'auditor' ? '审计者' : '维护者'
}

function statusText(ledger) {
  if (!ledger) return ''
  return ledger.status === 'archived' ? '已归档 · 只读' : '正常'
}

function isArchived(ledger) {
  return !!ledger && ledger.status === 'archived'
}

// LedgerView → 列表展示行（首页 sheet / 我的 / 账本页共用字段）
function row(ledger, currentId) {
  if (!ledger) return null
  const name = ledger.name || ''
  return {
    id: ledger.id,
    name,
    initial: name ? name.charAt(0) : '账',
    status: ledger.status,
    archived: isArchived(ledger),
    statusText: statusText(ledger),
    isOwner: !!ledger.isOwner,
    roleText: roleText(ledger),
    memberCount: ledger.memberCount || 0,
    current: !!currentId && ledger.id === currentId
  }
}

module.exports = { roleText, statusText, isArchived, row }
