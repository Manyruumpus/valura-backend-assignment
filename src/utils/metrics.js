const client = require('prom-client');

// Create a Registry
const register = new client.Registry();

// Add default metrics
client.collectDefaultMetrics({ register });

// Custom metrics
const ordersReceivedTotal = new client.Counter({
    name: 'orders_received_total',
    help: 'Total number of orders received',
    labelNames: ['type', 'side'],
    registers: [register],
});

const ordersMatchedTotal = new client.Counter({
    name: 'orders_matched_total',
    help: 'Total number of orders matched',
    registers: [register],
});

const ordersRejectedTotal = new client.Counter({
    name: 'orders_rejected_total',
    help: 'Total number of orders rejected',
    labelNames: ['reason'],
    registers: [register],
});

const orderLatencyHistogram = new client.Histogram({
    name: 'order_latency_seconds',
    help: 'Order processing latency in seconds',
    buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
    registers: [register],
});

const currentOrderbookDepth = new client.Gauge({
    name: 'current_orderbook_depth',
    help: 'Current depth of the orderbook',
    labelNames: ['side', 'instrument'],
    registers: [register],
});

module.exports = {
    register,
    ordersReceivedTotal,
    ordersMatchedTotal,
    ordersRejectedTotal,
    orderLatencyHistogram,
    currentOrderbookDepth,
};
