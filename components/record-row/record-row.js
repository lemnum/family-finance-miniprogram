Component({
  properties: {
    item: { type: Object, value: null },
    showDivider: { type: Boolean, value: true }
  },
  methods: {
    onTap() {
      const item = this.data.item
      if (!item) return
      this.triggerEvent('select', { id: item.logicalRecordId || item.id })
    }
  }
})
