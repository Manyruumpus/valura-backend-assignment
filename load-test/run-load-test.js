const http = require('http');
const fs = require('fs');

const HOST = 'localhost';
const PORT = 3000;
const TARGET_RPS = 2000; // Target: 2000 orders/sec
const DURATION_SEC = 60; // Run for 60 seconds
const BATCH_SIZE = 100; // Send in batches

// Load test orders (use smaller sample for actual test)
const limitOrders = JSON.parse(fs.readFileSync('fixtures/limit_orders.json')).slice(0, 10000);
const marketOrders = JSON.parse(fs.readFileSync('fixtures/market_orders.json')).slice(0, 1000);
const allOrders = [...limitOrders, ...marketOrders];

let ordersSubmitted = 0;
let ordersSucceeded = 0;
let ordersFailed = 0;
let latencies = [];

function submitOrder(order) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const data = JSON.stringify(order);
    
    const options = {
      hostname: HOST,
      port: PORT,
      path: '/orders',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length
      }
    };
    
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        const latency = Date.now() - startTime;
        latencies.push(latency);
        
        if (res.statusCode === 200) {
          ordersSucceeded++;
        } else {
          ordersFailed++;
        }
        resolve();
      });
    });
    
    req.on('error', () => {
      ordersFailed++;
      resolve();
    });
    
    req.write(data);
    req.end();
  });
}

async function runLoadTest() {
  console.log('='.repeat(60));
  console.log('LOAD TEST STARTING');
  console.log(`Target: ${TARGET_RPS} orders/sec for ${DURATION_SEC} seconds`);
  console.log(`Total orders to submit: ${TARGET_RPS * DURATION_SEC}`);
  console.log('='.repeat(60));
  
  const startTime = Date.now();
  const endTime = startTime + (DURATION_SEC * 1000);
  const delayBetweenBatches = (BATCH_SIZE / TARGET_RPS) * 1000;
  
  let orderIndex = 0;
  
  while (Date.now() < endTime) {
    const batchStart = Date.now();
    const batch = [];
    
    for (let i = 0; i < BATCH_SIZE && orderIndex < allOrders.length; i++) {
      const order = { ...allOrders[orderIndex % allOrders.length] };
      order.idempotency_key = `load-${orderIndex}-${Date.now()}-${Math.random()}`;
      batch.push(submitOrder(order));
      ordersSubmitted++;
      orderIndex++;
    }
    
    await Promise.all(batch);
    
    const elapsed = Date.now() - batchStart;
    const sleepTime = Math.max(0, delayBetweenBatches - elapsed);
    
    if (sleepTime > 0) {
      await new Promise(resolve => setTimeout(resolve, sleepTime));
    }
    
    // Progress update every 1000 orders
    if (ordersSubmitted % 1000 === 0) {
      console.log(`Progress: ${ordersSubmitted} orders submitted...`);
    }
  }
  
  // Wait for remaining responses
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  // Calculate statistics
  const totalTime = (Date.now() - startTime) / 1000;
  const actualRPS = ordersSubmitted / totalTime;
  
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.50)] || 0;
  const p90 = latencies[Math.floor(latencies.length * 0.90)] || 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;
  const median = p50;
  const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length || 0;
  
  console.log('\n' + '='.repeat(60));
  console.log('LOAD TEST RESULTS');
  console.log('='.repeat(60));
  console.log(`Total Duration: ${totalTime.toFixed(2)}s`);
  console.log(`Orders Submitted: ${ordersSubmitted}`);
  console.log(`Orders Succeeded: ${ordersSucceeded}`);
  console.log(`Orders Failed: ${ordersFailed}`);
  console.log(`Actual Throughput: ${actualRPS.toFixed(2)} orders/sec`);
  console.log(`\nLatency Statistics (ms):`);
  console.log(`  Mean: ${mean.toFixed(2)}ms`);
  console.log(`  Median (p50): ${median}ms`);
  console.log(`  p90: ${p90}ms`);
  console.log(`  p99: ${p99}ms`);
  console.log('='.repeat(60));
  
  // Save results
  const results = {
    timestamp: new Date().toISOString(),
    duration_sec: totalTime,
    orders_submitted: ordersSubmitted,
    orders_succeeded: ordersSucceeded,
    orders_failed: ordersFailed,
    throughput_rps: actualRPS,
    latency: { mean, median, p50, p90, p99 }
  };
  
  fs.writeFileSync(
    'load-test/results.json',
    JSON.stringify(results, null, 2)
  );
  
  console.log('\nResults saved to: load-test/results.json\n');
}

runLoadTest().catch(console.error);
