// Simple SSE broadcaster
const clients = new Set();

function initSSE(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(': connected\n\n'); // comment to keep connection open
  clients.add(res);

  req.on('close', () => {
    clients.delete(res);
    try { res.end(); } catch {}
  });
}

// Helper to send a named event with JSON payload
function send(event, payload) {
  const msg = `event: ${event}\n` + `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try { res.write(msg); } catch {}
  }
}

// Public helpers
function broadcastTrades(trades) {
  if (!trades || trades.length === 0) return;
  send('trades', { trades });
}

function broadcastOrderUpdate(order) {
  send('orders', { order });
}

function broadcastOrderbookDelta(delta) {
  // delta: { instrument, side, price, total }
  send('orderbook_deltas', delta);
}

module.exports = {
  initSSE,
  broadcastTrades,
  broadcastOrderUpdate,
  broadcastOrderbookDelta,
};
