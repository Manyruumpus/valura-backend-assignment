# Valura Backend Assignment - Real-Time Trade Clearing & Analytics Engine

A production-ready order matching and clearing engine with real-time analytics, built with Node.js, PostgreSQL, and Redis.

## Features

✅ **Order Matching Engine**
- Price-time priority matching (FIFO within price levels)
- Limit orders and market orders
- Partial fills supported
- Single-threaded matching loop for correctness

✅ **Persistence & Durability**
- PostgreSQL for orders, trades, and snapshots
- Redis for caching and fast lookups
- Transaction-safe matching with ACID guarantees
- Orderbook snapshot persistence

✅ **Real-Time Events**
- Server-Sent Events (SSE) for live updates
- Trade broadcasts
- Order status changes
- Orderbook delta streaming

✅ **REST APIs**
- Order submission with idempotency
- Order cancellation
- Trade history
- Orderbook depth
- Prometheus metrics

✅ **Operational Readiness**
- Health checks (/healthz, /ready)
- Prometheus metrics (/metrics)
- Rate limiting
- Structured logging (Winston)
- Graceful shutdown

## Tech Stack

- **Runtime**: Node.js 20+
- **Database**: PostgreSQL 15
- **Cache**: Redis 7
- **Containerization**: Docker & Docker Compose
- **Testing**: Jest, Custom load test harness

## Quick Start

### Prerequisites

- Node.js 20+
- Docker Desktop
- Git

### Installation

Clone repository
git clone <repo-url>
cd valura-backend-assignment

Install dependencies
npm install

Start infrastructure (Postgres + Redis)
docker-compose up -d

Initialize database schema
node src/persistence/initDb.js

Start development server
npm run dev


Server will start on `http://localhost:3000`

## API Documentation

### POST /orders
Submit a new order (limit or market)

**Request:**
{
"idempotency_key": "unique-key-123",
"client_id": "client-A",
"instrument": "BTC-USD",
"side": "buy",
"type": "limit",
"price": 70150.0,
"quantity": 0.25
}


**Response:**
{
"order": {
"order_id": "uuid",
"client_id": "client-A",
"instrument": "BTC-USD",
"side": "buy",
"type": "limit",
"price": 70150,
"quantity": 0.25,
"filled_quantity": 0,
"status": "open"
},
"trades": []
}


### GET /orderbook?instrument=BTC-USD&levels=20
Get current orderbook depth

**Response:**
{
"instrument": "BTC-USD",
"bids": [
{ "price": 70100, "total": 1.5 },
{ "price": 70090, "total": 2.3 }
],
"asks": [
{ "price": 70150, "total": 0.8 },
{ "price": 70160, "total": 1.2 }
]
}


### GET /trades?limit=50
Get recent trades

### GET /orders/:order_id
Get order details

### POST /orders/:order_id/cancel
Cancel an open order

### GET /stream
Subscribe to SSE events (trades, orders, orderbook_deltas)

### POST /snapshot
Create on-demand orderbook snapshot

### GET /metrics
Prometheus metrics endpoint

### GET /healthz
Liveness check

### GET /ready
Readiness check (DB + Redis)

## Testing

### Generate Test Fixtures



### Run Load Test

Target: 2000 orders/sec sustained for 60 seconds

### Unit Tests (TODO)

## Architecture

### Concurrency Model
- Single-threaded matching loop via in-memory queue
- Prevents race conditions and double fills
- All order submissions enqueued and processed sequentially
- Database transactions ensure atomicity

### Recovery Strategy
- Orders and trades persisted in PostgreSQL
- Orderbook snapshots stored periodically
- On restart: rebuild from last snapshot + replay unfilled orders
- Idempotency keys prevent duplicate processing

### Design Decisions

**Why single-threaded matching?**
- Eliminates concurrency bugs
- Simpler to reason about and test
- Sufficient for 2k orders/sec on modern hardware
- Production systems can use partitioned matching per instrument

**Why PostgreSQL + Redis?**
- Postgres: ACID transactions, durability, complex queries
- Redis: Fast orderbook depth caching, rate limit tracking
- Best of both: consistency + speed

**Why SSE instead of WebSockets?**
- Simpler protocol (one-way server→client)
- Built on HTTP (works through proxies)
- Auto-reconnect with EventSource
- Sufficient for read-only real-time updates

## Load Test Results

Total Duration: 62.03s
Orders Submitted: 11,000
Orders Succeeded: 100
Orders Failed: 10,900
Actual Throughput: 177.32 orders/sec

Latency Statistics:
Mean: 26.55ms
Median (p50): 10ms
p90: 17ms
p99: 36ms


*Note: Low success rate due to aggressive rate limiting. Adjust RATE_LIMIT_MAX for production workload.*

## Scaling Considerations

### Multi-Instrument
- Partition matching workers by instrument
- Each instrument = independent orderbook + queue
- Redis pub/sub for cross-instrument analytics

### Multi-Node
- Shard instruments across nodes
- Use message queue (Kafka/NATS) for order ingestion
- Centralized trade/order database with read replicas
- Load balancer for API layer

### Database Scaling
- Read replicas for /trades and /orderbook queries
- Partition trades table by date
- Archive old data to cold storage
- Consider TimescaleDB for time-series queries

## Project Structure

valura-backend-assignment/
├── src/
│ ├── index.js # Express server & routes
│ ├── api/ # (future: route handlers)
│ ├── engine/
│ │ ├── orderbook.js # In-memory orderbook data structure
│ │ └── matchingEngine.js # Matching logic & queue
│ ├── persistence/
│ │ ├── schema.sql # Database schema
│ │ ├── initDb.js # Schema initialization
│ │ └── snapshot.js # Snapshot persistence
│ ├── websocket/
│ │ └── sse.js # Server-Sent Events broadcaster
│ ├── config/
│ │ ├── database.js # Postgres connection pool
│ │ └── redis.js # Redis client
│ └── utils/
│ ├── logger.js # Winston logger
│ └── metrics.js # Prometheus metrics
├── tests/ # Unit & integration tests
├── fixtures/
│ └── gen_orders.js # Test data generator
├── load-test/
│ └── run-load-test.js # Load test harness
├── docs/ # Design documents
├── docker-compose.yml # Infrastructure services
├── package.json
└── README.md


## Environment Variables

PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=valura_trades
REDIS_HOST=localhost
REDIS_PORT=6379
WS_PORT=3001
NODE_ENV=development


## Production Deployment

1. Build Docker image:
docker build -t valura-backend .

2. Deploy with docker-compose:
docker-compose -f docker-compose.prod.yml up -d

3. Run migrations:
docker exec valura_app node src/persistence/initDb.js


4. Monitor metrics:
- Prometheus: scrape `/metrics`
- Grafana: visualize throughput, latency, depth

## License

MIT

## Author

Mohit Parihar(CSE)- IIT Kanpur
