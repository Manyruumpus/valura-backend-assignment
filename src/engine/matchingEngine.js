const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const logger = require('../utils/logger');
const {
  ordersReceivedTotal,
  ordersMatchedTotal,
  ordersRejectedTotal,
  orderLatencyHistogram,
  currentOrderbookDepth,
} = require('../utils/metrics');
const { OrderBook } = require('./orderbook');
const sse = require('../websocket/sse');
const book = new OrderBook('BTC-USD');

// Simple single-threaded enqueue to avoid races
const queue = [];
let running = false;

function validateOrder(o) {
  if (!o.client_id || !o.instrument || !o.side || !o.type) return 'missing required fields';
  if (!['buy','sell'].includes(o.side)) return 'invalid side';
  if (!['limit','market'].includes(o.type)) return 'invalid type';
  if (o.type === 'limit' && (o.price === undefined || o.price === null)) return 'price required for limit';
  if (o.quantity === undefined || Number(o.quantity) <= 0) return 'quantity must be > 0';
  return null;
}

async function persistTrade(client, trade) {
  await client.query(
    `INSERT INTO trades (trade_id, buy_order_id, sell_order_id, instrument, price, quantity)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [trade.trade_id, trade.buy_order_id, trade.sell_order_id, trade.instrument, trade.price, trade.quantity]
  );
}

async function persistOrderState(client, order) {
  await client.query(
    `INSERT INTO orders (order_id, client_id, instrument, side, type, price, quantity, filled_quantity, status, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOW(), NOW())
     ON CONFLICT (order_id) DO UPDATE SET
       filled_quantity = EXCLUDED.filled_quantity,
       status = EXCLUDED.status,
       updated_at = NOW()`,
    [order.order_id, order.client_id, order.instrument, order.side, order.type, order.price, order.quantity, order.filled_quantity, order.status]
  );
}

function matchAgainstSide(incoming, oppositeSide) {
  const trades = [];
  const updatedResting = [];
  let remaining = remainingOf(incoming);

  while (remaining > 0) {
    const bestLevel = oppositeSide.bestLevel();
    if (!bestLevel) break;

    if (incoming.type === 'limit') {
      if (incoming.side === 'buy' && bestLevel.price > Number(incoming.price)) break;
      if (incoming.side === 'sell' && bestLevel.price < Number(incoming.price)) break;
    }

    const head = bestLevel.peek();
    if (!head) break;

    const headRemaining = remainingOf(head);
    const fillQty = Math.min(remaining, headRemaining);

    const trade = {
      trade_id: uuidv4(),
      buy_order_id: incoming.side === 'buy' ? incoming.order_id : head.order_id,
      sell_order_id: incoming.side === 'sell' ? incoming.order_id : head.order_id,
      instrument: incoming.instrument,
      price: bestLevel.price,
      quantity: fillQty
    };
    trades.push(trade);

    // Update fills
    incoming.filled_quantity = Number(incoming.filled_quantity || 0) + fillQty;
    head.filled_quantity = Number(head.filled_quantity || 0) + fillQty;

    // Track resting order new status
    head.status = statusFromRemaining(head);
    updatedResting.push({
      order_id: head.order_id,
      client_id: head.client_id,
      instrument: head.instrument,
      side: head.side,
      type: head.type,
      price: head.price,
      quantity: head.quantity,
      filled_quantity: head.filled_quantity,
      status: head.status
    });

    remaining -= fillQty;
    bestLevel.dequeueIfFilled();
    bestLevel.recomputeTotal();
    if (bestLevel.total <= 0) {
      oppositeSide.removeIfZero(bestLevel.price);
    }
    ordersMatchedTotal.inc();
  }

  // Update incoming status
  incoming.status = statusFromRemaining(incoming);

  return { trades, updatedResting };
}

async function processOne(item) {
  const stopTimer = orderLatencyHistogram.startTimer();
  const { payload, resolve, reject } = item;
  const err = validateOrder(payload);
  if (err) {
    ordersRejectedTotal.inc({ reason: 'validation' });
    return resolve({ error: err, status: 'rejected' });
  }

  const order = {
    order_id: payload.order_id || uuidv4(),
    client_id: payload.client_id,
    instrument: payload.instrument,
    side: payload.side,
    type: payload.type,
    price: payload.type === 'limit' ? Number(payload.price) : null,
    quantity: Number(payload.quantity),
    filled_quantity: 0,
    status: 'open',
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Persist initial order row if not exists
    await client.query(
      `INSERT INTO orders (order_id, client_id, instrument, side, type, price, quantity, filled_quantity, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOW(), NOW())
       ON CONFLICT (order_id) DO NOTHING`,
      [order.order_id, order.client_id, order.instrument, order.side, order.type, order.price, order.quantity, 0, 'open']
    );

    // Matching
    const { trades, updatedResting } =
      order.side === 'buy'
        ? matchAgainstSide(order, book.asks)
        : matchAgainstSide(order, book.bids);

    // Persist trades
    for (const t of trades) {
      await persistTrade(client, t);
    }

    // Persist updated resting orders
    for (const u of updatedResting) {
      await persistOrderState(client, u);
    }

    // If limit and still remaining, place on the book
    const remaining = Number(order.quantity) - Number(order.filled_quantity || 0);
    if (order.type === 'limit' && remaining > 0) {
      if (order.side === 'buy') book.bids.addOrder(order);
      else book.asks.addOrder(order);
      order.status = Number(order.filled_quantity) > 0 ? 'partially_filled' : 'open';
    } else if (remaining === 0) {
      order.status = 'filled';
    }

    // Persist final state for incoming order
    await persistOrderState(client, order);

    await client.query('COMMIT');

    // === THIS BLOCK WAS MOVED HERE ===
    // After persisting trades and COMMIT succeeds
    if (trades.length > 0) {
      sse.broadcastTrades(trades);
    }

    // Always announce incoming order’s final state
    sse.broadcastOrderUpdate({
      order_id: order.order_id,
      status: order.status,
      filled_quantity: order.filled_quantity,
      side: order.side,
      type: order.type,
      price: order.price,
      quantity: order.quantity,
      instrument: order.instrument,
    });

    // Emit a simple orderbook delta for best levels (optional: expand later)
    const bestBid = book.bids.bestLevel();
    const bestAsk = book.asks.bestLevel();
    if (bestBid) {
      sse.broadcastOrderbookDelta({ instrument: book.instrument, side: 'buy', price: bestBid.price, total: bestBid.total });
    }
    if (bestAsk) {
      sse.broadcastOrderbookDelta({ instrument: book.instrument, side: 'sell', price: bestAsk.price, total: bestAsk.total });
    }
    // === END OF MOVED BLOCK ===

    currentOrderbookDepth.set({ side: 'buy', instrument: book.instrument }, book.bids.prices.length);
    currentOrderbookDepth.set({ side: 'sell', instrument: book.instrument }, book.asks.prices.length);

    ordersReceivedTotal.inc({ type: order.type, side: order.side });
    stopTimer();

    resolve({ order, trades });
  } catch (e) {
    await client.query('ROLLBACK');
    logger.error('processOne error', { error: e.message });
    ordersRejectedTotal.inc({ reason: 'db_or_engine' });
    reject(e);
  } finally {
    client.release();
  }
}

function pump() {
  if (running) return;
  running = true;
  (async function loop() {
    while (queue.length) {
      const item = queue.shift();
      await processOne(item);
    }
    running = false;
  })();
}

function submit(payload) {
  return new Promise((resolve, reject) => {
    queue.push({ payload, resolve, reject });
    pump();
  });
}

// Read helpers
function topOfBook(levels = 20) {
  return {
    instrument: book.instrument,
    bids: book.bids.depth(levels),
    asks: book.asks.depth(levels),
  };
}

module.exports = { submit, topOfBook };

function remainingOf(o) {
  return Number(o.quantity) - Number(o.filled_quantity || 0);
}
function statusFromRemaining(o) {
  const rem = remainingOf(o);
  if (rem <= 0) return 'filled';
  return Number(o.filled_quantity || 0) > 0 ? 'partially_filled' : 'open';
}


function cancelInMemory(orderId) {
  let changed = false;
  if (book.bids.removeOrder(orderId)) {
    changed = true;
    currentOrderbookDepth.set({ side: 'buy', instrument: book.instrument }, book.bids.prices.length);
  }
  if (book.asks.removeOrder(orderId)) {
    changed = true;
    currentOrderbookDepth.set({ side: 'sell', instrument: book.instrument }, book.asks.prices.length);
  }
  return changed;
}

module.exports = { submit, topOfBook, cancelInMemory };
