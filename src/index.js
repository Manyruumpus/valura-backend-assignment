require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const { submit, topOfBook, cancelInMemory } = require('./engine/matchingEngine');

const { saveSnapshot, getLatestSnapshot } = require('./persistence/snapshot');

const logger = require('./utils/logger');
const pool = require('./config/database');
const redis = require('./config/redis');
const {
  register,
  ordersReceivedTotal,
  ordersMatchedTotal,
  ordersRejectedTotal,
  orderLatencyHistogram,
  currentOrderbookDepth,
} = require('./utils/metrics');

const app = express();
const PORT = process.env.PORT || 3000;

// Simple rate limiter (in-memory)
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW = 1000; // 1 minute
const RATE_LIMIT_MAX = 10000; // 100 requests per minute per IP

function rateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  
  if (!rateLimitMap.has(ip)) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
    return next();
  }
  
  const record = rateLimitMap.get(ip);
  
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + RATE_LIMIT_WINDOW;
    return next();
  }
  
  if (record.count >= RATE_LIMIT_MAX) {
    return res.status(429).json({ error: 'Rate limit exceeded. Try again later.' });
  }
  
  record.count++;
  next();
}

// Apply to all routes
app.use(rateLimiter);


// Middleware
app.use(express.json());
app.use(cors());
app.use(morgan('dev'));

// Health endpoints
app.get('/healthz', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Optional readiness checks (DB + Redis)
app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    await redis.ping();
    res.status(200).send('ready');
  } catch (e) {
    res.status(503).send('not ready');
  }
});

// Metrics endpoint (Prometheus)
app.get('/metrics', async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    const metrics = await register.metrics();
    res.end(metrics);
  } catch (err) {
    res.status(500).end(err.message);
  }
});

// Root
app.get('/', (req, res) => {
  res.send('Valura backend is running');
});

// Start server
const server = app.listen(PORT, () => {
  logger.info(`HTTP server listening on port ${PORT}`);
});

// Graceful shutdown
function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down...`);
  server.close(async () => {
    try {
      await pool.end();
    } catch {}
    try {
      await redis.quit();
    } catch {}
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = { app, server };


// POST /snapshot - create on-demand snapshot
app.post('/snapshot', async (req, res) => {
  try {
    const result = await saveSnapshot('BTC-USD');
    res.json({ 
      message: 'Snapshot saved', 
      snapshot_id: result.snapshot_id,
      created_at: result.created_at
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /snapshot - get latest snapshot
app.get('/snapshot', async (req, res) => {
  try {
    const snapshot = await getLatestSnapshot('BTC-USD');
    if (!snapshot) {
      return res.status(404).json({ error: 'No snapshot found' });
    }
    res.json(snapshot);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /orders with idempotency
app.post('/orders', async (req, res) => {
  const { idempotency_key, ...payload } = req.body || {};
  if (!idempotency_key) return res.status(400).json({ error: 'idempotency_key required' });

  try {
    // check idempotency cache
    const { rows } = await pool.query('SELECT response_data FROM idempotency_keys WHERE idempotency_key=$1', [idempotency_key]);
    if (rows.length) {
      return res.status(200).json(rows[0].response_data);
    }

    const result = await submit(payload);

    // cache response atomically
    await pool.query(
      `INSERT INTO idempotency_keys (idempotency_key, order_id, response_data, created_at)
       VALUES ($1,$2,$3,NOW())
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [idempotency_key, result.order?.order_id || null, result]
    );

    res.status(200).json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /orderbook
app.get('/orderbook', (req, res) => {
  const levels = Math.min(Number(req.query.levels) || 20, 100);
  res.json(topOfBook(levels));
});
// GET /trades - recent trades
app.get('/trades', async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 500);
    const { rows } = await pool.query(
      `SELECT trade_id, buy_order_id, sell_order_id, instrument, price, quantity, created_at 
       FROM trades 
       ORDER BY created_at DESC 
       LIMIT $1`,
      [limit]
    );
    res.json({ trades: rows, count: rows.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /orders/:order_id - order details
app.get('/orders/:order_id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT order_id, client_id, instrument, side, type, price, quantity, filled_quantity, status, created_at, updated_at 
       FROM orders 
       WHERE order_id = $1`,
      [req.params.order_id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /orders/:order_id/cancel - cancel order
app.post('/orders/:order_id/cancel', async (req, res) => {
  try {
    const { order_id } = req.params;
    
    // Get current order
    const { rows } = await pool.query(
      `SELECT * FROM orders WHERE order_id = $1`,
      [order_id]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    
    const order = rows[0];
    
    if (order.status === 'filled') {
      return res.status(400).json({ error: 'Cannot cancel filled order' });
    }
    
    if (order.status === 'cancelled') {
      return res.json({ message: 'Order already cancelled', order });
    }
    
    // Update status to cancelled
    await pool.query(
      `UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE order_id = $1`,
      [order_id]
    );
    
    // Remove from in-memory book if present
    cancelInMemory(order_id);

    const updatedOrder = { ...order, status: 'cancelled' };
    res.json({ message: 'Order cancelled', order: updatedOrder });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const sse = require('./websocket/sse');

// SSE stream for clients to subscribe
app.get('/stream', (req, res) => sse.initSSE(req, res));
