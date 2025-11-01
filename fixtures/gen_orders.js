const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

// Generate realistic limit orders across a price band
function generateLimitOrders(count = 100000) {
  const orders = [];
  const basePrice = 70000;
  const priceRange = 1000; // ±500 from base
  
  for (let i = 0; i < count; i++) {
    const side = Math.random() > 0.5 ? 'buy' : 'sell';
    const priceOffset = (Math.random() - 0.5) * priceRange;
    const price = basePrice + priceOffset;
    const quantity = (Math.random() * 2 + 0.1).toFixed(8); // 0.1 to 2.1 BTC
    
    orders.push({
      idempotency_key: `fixture-${i}-${Date.now()}`,
      client_id: `client-${Math.floor(Math.random() * 1000)}`,
      instrument: 'BTC-USD',
      side,
      type: 'limit',
      price: parseFloat(price.toFixed(2)),
      quantity: parseFloat(quantity)
    });
  }
  
  return orders;
}

// Generate burst of market orders
function generateMarketOrders(count = 1000) {
  const orders = [];
  
  for (let i = 0; i < count; i++) {
    const side = Math.random() > 0.5 ? 'buy' : 'sell';
    const quantity = (Math.random() * 0.5 + 0.05).toFixed(8); // 0.05 to 0.55 BTC
    
    orders.push({
      idempotency_key: `market-${i}-${Date.now()}`,
      client_id: `client-${Math.floor(Math.random() * 1000)}`,
      instrument: 'BTC-USD',
      side,
      type: 'market',
      quantity: parseFloat(quantity)
    });
  }
  
  return orders;
}

// Main
const limitOrders = generateLimitOrders(100000);
const marketOrders = generateMarketOrders(1000);

fs.writeFileSync(
  'fixtures/limit_orders.json',
  JSON.stringify(limitOrders, null, 2)
);

fs.writeFileSync(
  'fixtures/market_orders.json',
  JSON.stringify(marketOrders, null, 2)
);

console.log(`✓ Generated ${limitOrders.length} limit orders`);
console.log(`✓ Generated ${marketOrders.length} market orders`);
console.log('Files saved: fixtures/limit_orders.json, fixtures/market_orders.json');
