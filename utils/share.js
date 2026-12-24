/**
 * 小程序转发的统一口径：用于「把小程序推荐给朋友」。
 * 卡片固定指向登录页，不携带账本 ID / 金额 / 昵称等任何业务数据，
 * 避免家庭财务信息随聊天卡片外泄。
 */
const SHARE_TITLE = '家庭记账 · 和家人一起记好每一笔'
const SHARE_PATH = '/pages/login/login'

function appShareMessage() {
  return {
    title: SHARE_TITLE,
    path: SHARE_PATH
  }
}

module.exports = {
  appShareMessage
}
