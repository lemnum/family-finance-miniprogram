Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    maskClosable: { type: Boolean, value: true }
  },
  methods: {
    noop() {},
    onMask() {
      if (this.data.maskClosable) this.triggerEvent('close')
    },
    onClose() {
      this.triggerEvent('close')
    }
  }
})
