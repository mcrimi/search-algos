export class MinHeap {
  constructor(compare = (a, b) => a.priority - b.priority) {
    this.data = [];
    this.compare = compare;
  }

  get size() {
    return this.data.length;
  }

  isEmpty() {
    return this.data.length === 0;
  }

  peek() {
    return this.data[0];
  }

  push(item) {
    this.data.push(item);
    this._siftUp(this.data.length - 1);
  }

  pop() {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      this._siftDown(0);
    }
    return top;
  }

  _siftUp(idx) {
    const { data, compare } = this;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (compare(data[idx], data[parent]) < 0) {
        const tmp = data[idx];
        data[idx] = data[parent];
        data[parent] = tmp;
        idx = parent;
      } else {
        break;
      }
    }
  }

  _siftDown(idx) {
    const { data, compare } = this;
    const n = data.length;
    while (true) {
      let smallest = idx;
      const left = (idx << 1) + 1;
      const right = left + 1;
      if (left < n && compare(data[left], data[smallest]) < 0) {
        smallest = left;
      }
      if (right < n && compare(data[right], data[smallest]) < 0) {
        smallest = right;
      }
      if (smallest !== idx) {
        const tmp = data[idx];
        data[idx] = data[smallest];
        data[smallest] = tmp;
        idx = smallest;
      } else {
        break;
      }
    }
  }
}
