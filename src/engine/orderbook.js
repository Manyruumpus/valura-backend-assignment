class PriceLevel {
  constructor(price) {
    this.price = price;
    this.queue = [];
    this.total = 0;
  }
  enqueue(order) {
    this.queue.push(order);
    this.total += Number(order.quantity) - Number(order.filled_quantity || 0);
  }
  peek() {
    return this.queue[0];
  }
  dequeueIfFilled() {
    while (this.queue.length && Number(this.queue[0].quantity) - Number(this.queue[0].filled_quantity || 0) <= 0) {
      this.queue.shift();
    }
    this.recomputeTotal();
  }
  removeOrder(orderId) {
    const idx = this.queue.findIndex(o => o.order_id === orderId);
    if (idx === -1) return false;
    this.queue.splice(idx, 1);
    this.recomputeTotal();
    return true;
  }
  recomputeTotal() {
    this.total = this.queue.reduce((acc, o) => acc + (Number(o.quantity) - Number(o.filled_quantity || 0)), 0);
  }
  isEmpty() {
    return this.queue.length === 0;
  }
}

class SideBook {
  constructor(isBid) {
    this.isBid = isBid;
    this.levels = new Map();
    this.prices = [];
  }
  _insertPrice(price) {
    const p = Number(price);
    if (this.levels.has(p)) return;
    let idx = this.prices.findIndex(x => this.isBid ? x < p : x > p);
    if (idx === -1) this.prices.push(p); else this.prices.splice(idx, 0, p);
    this.levels.set(p, new PriceLevel(p));
  }
  addOrder(order) {
    this._insertPrice(order.price);
    this.levels.get(Number(order.price)).enqueue(order);
  }
  bestPrice() {
    return this.prices[0];
  }
  bestLevel() {
    const p = this.bestPrice();
    return p === undefined ? null : this.levels.get(p);
  }
  removeIfZero(price) {
    const p = Number(price);
    const level = this.levels.get(p);
    if (!level) return;
    if (level.total <= 0 || level.isEmpty()) {
      this.levels.delete(p);
      const idx = this.prices.indexOf(p);
      if (idx !== -1) this.prices.splice(idx, 1);
    }
  }
  removeOrder(orderId) {
    // Scan all levels (single-instrument, single-node impl keeps this simple)
    for (const p of [...this.prices]) {
      const lvl = this.levels.get(p);
      if (lvl && lvl.removeOrder(orderId)) {
        if (lvl.isEmpty()) this.removeIfZero(p);
        return true;
      }
    }
    return false;
  }
  depth(levels) {
    const out = [];
    for (let i = 0; i < Math.min(levels, this.prices.length); i++) {
      const p = this.prices[i];
      const lvl = this.levels.get(p);
      out.push({ price: p, total: lvl.total });
    }
    return out;
  }
}

class OrderBook {
  constructor(instrument) {
    this.instrument = instrument;
    this.bids = new SideBook(true);
    this.asks = new SideBook(false);
  }
}

module.exports = { OrderBook };
