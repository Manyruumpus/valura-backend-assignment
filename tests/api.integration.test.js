const request = require('supertest');
require('dotenv').config();

let app, server;
beforeAll(() => {
  const mod = require('../src/index');
  app = mod.app;
  server = mod.server;
});

afterAll((done) => {
  server.close(() => {
    setTimeout(() => done(), 500); // Give time for cleanup
  });
});

describe('API integration', () => {
  test('health and metrics endpoints', async () => {
    await request(app).get('/healthz').expect(200);
    await request(app).get('/metrics').expect(200);
  });

  test('submit limit sell, then market buy matches and persists trade', async () => {
    const timestamp = Date.now();
    
    // Submit limit sell
    const sellRes = await request(app)
      .post('/orders')
      .send({
        idempotency_key: `it-sell-${timestamp}`,
        client_id: 'T1',
        instrument: 'BTC-USD',
        side: 'sell',
        type: 'limit',
        price: 70100.0,
        quantity: 0.5,
      })
      .expect(200)
      .expect('Content-Type', /json/);

    expect(sellRes.body.order.status).toBe('open');
    const sellOrderId = sellRes.body.order.order_id;

    // Submit market buy that matches
    const buyRes = await request(app)
      .post('/orders')
      .send({
        idempotency_key: `it-buy-${timestamp}`,
        client_id: 'T2',
        instrument: 'BTC-USD',
        side: 'buy',
        type: 'market',
        quantity: 0.25,
      })
      .expect(200);

    expect(buyRes.body.trades.length).toBeGreaterThanOrEqual(1);
    expect(buyRes.body.order.status).toBe('filled');
    expect(buyRes.body.order.filled_quantity).toBe(0.25);

    // Idempotency: resend same key returns same result
    const retry = await request(app)
      .post('/orders')
      .send({
        idempotency_key: `it-buy-${timestamp}`,
        client_id: 'T2',
        instrument: 'BTC-USD',
        side: 'buy',
        type: 'market',
        quantity: 0.25,
      })
      .expect(200);

    expect(retry.body.order.order_id).toBe(buyRes.body.order.order_id);

    // Verify sell order is now partially filled (0.25 out of 0.5)
    const orderState = await request(app)
      .get(`/orders/${sellOrderId}`)
      .expect(200);

    expect(orderState.body.status).toBe('partially_filled');
    expect(parseFloat(orderState.body.filled_quantity)).toBe(0.25);

    // Cancel remaining and verify status
    const cancelRes = await request(app)
      .post(`/orders/${sellOrderId}/cancel`)
      .expect(200);

    expect(cancelRes.body.message).toContain('cancelled');

    const orderState2 = await request(app)
      .get(`/orders/${sellOrderId}`)
      .expect(200);

    expect(orderState2.body.status).toBe('cancelled');
  });

  test('orderbook and trades endpoints', async () => {
    const obRes = await request(app)
      .get('/orderbook?instrument=BTC-USD&levels=5')
      .expect(200);

    expect(obRes.body).toHaveProperty('bids');
    expect(obRes.body).toHaveProperty('asks');
    expect(obRes.body.instrument).toBe('BTC-USD');

    const tradesRes = await request(app)
      .get('/trades?limit=10')
      .expect(200);

    expect(tradesRes.body).toHaveProperty('trades');
    expect(Array.isArray(tradesRes.body.trades)).toBe(true);
  });

  test('snapshot endpoints', async () => {
    const createRes = await request(app)
      .post('/snapshot')
      .expect(200);

    expect(createRes.body).toHaveProperty('snapshot_id');

    const getRes = await request(app)
      .get('/snapshot')
      .expect(200);

    expect(getRes.body).toHaveProperty('snapshot_data');
  });
});
