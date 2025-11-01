const { OrderBook } = require('../src/engine/orderbook');

describe('OrderBook price-time priority', () => {
  test('enqueues FIFO within same price level', () => {
    const ob = new OrderBook('BTC-USD');
    const o1 = { order_id: 'o1', price: 100, quantity: 1, side: 'sell' };
    const o2 = { order_id: 'o2', price: 100, quantity: 1, side: 'sell' };
    ob.asks.addOrder(o1);
    ob.asks.addOrder(o2);
    const lvl = ob.asks.bestLevel();
    expect(lvl.peek().order_id).toBe('o1');
  });

  test('best ask is the lowest price, best bid is highest', () => {
    const ob = new OrderBook('BTC-USD');
    ob.asks.addOrder({ order_id: 'a1', price: 101, quantity: 1, side: 'sell' });
    ob.asks.addOrder({ order_id: 'a2', price: 99, quantity: 1, side: 'sell' });
    ob.bids.addOrder({ order_id: 'b1', price: 95, quantity: 1, side: 'buy' });
    ob.bids.addOrder({ order_id: 'b2', price: 98, quantity: 1, side: 'buy' });
    expect(ob.asks.bestPrice()).toBe(99);
    expect(ob.bids.bestPrice()).toBe(98);
  });

  test('removeIfZero removes empty levels', () => {
    const ob = new OrderBook('BTC-USD');
    const o = { order_id: 'x', price: 100, quantity: 1, filled_quantity: 1, side: 'sell' };
    ob.asks.addOrder(o);
    const lvl = ob.asks.bestLevel();
    lvl.dequeueIfFilled();
    ob.asks.removeIfZero(100);
    expect(ob.asks.bestLevel()).toBeNull();
  });
});
