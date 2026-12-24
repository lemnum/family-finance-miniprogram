Component({
  properties: {
    label: { type: String, value: '' },
    leftText: { type: String, value: '' },
    pickerValue: { type: String, value: '' },
    pickerStart: { type: String, value: '' },
    pickerEnd: { type: String, value: '' },
    pickerFields: { type: String, value: 'month' },
    hideArrows: { type: Boolean, value: false }
  },
  methods: {
    onPrev() {
      this.triggerEvent('prev')
    },
    onNext() {
      this.triggerEvent('next')
    },
    onPick(e) {
      this.triggerEvent('pick', { value: e.detail.value })
    },
    onLeft() {
      this.triggerEvent('left')
    }
  }
})
