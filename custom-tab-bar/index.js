Component({
  data: {
    selected: 0
  },
  methods: {
    setSelected(index) {
      if (this.data.selected !== index) this.setData({ selected: index })
    },
    onTab(e) {
      const index = Number(e.currentTarget.dataset.index)
      const url = e.currentTarget.dataset.url
      if (!url) return
      wx.switchTab({ url })
    },
    onPlus() {
      wx.navigateTo({ url: '/pages/record-edit/record-edit' })
    }
  }
})
