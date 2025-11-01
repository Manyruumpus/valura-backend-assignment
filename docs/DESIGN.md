# Design Document - Valura Trading Engine

## System Architecture

### High-Level Components

┌─────────────┐
│ Client │
└──────┬──────┘
│ HTTP/SSE
▼
┌─────────────────────────────────┐
│ Express API Layer │
│ (/orders, /trades, /stream) │
└──────┬──────────────────┬───────┘
│ │
│ ▼
│ ┌──────────────┐
│ │ SSE Clients │
│ │ Broadcaster │
│ └──────────────┘
▼
┌─────────────────────────────────┐
│ Matching Engine Queue │
│ (Single-threaded FIFO) │
└──────┬──────────────────────────┘
│
▼
┌─────────────────────────────────┐
│ In-Memory Orderbook │
│ (Price-Time Priority) │
│ Bids: Desc | Asks: Asc │
└──────┬──────────────────────────┘
│
▼
┌──────────────┐ ┌──────────┐
│ PostgreSQL │ │ Redis │
│ (Orders, │ │ (Cache) │
│ Trades) │ │ │
└──────────────┘ └──────────┘

## Matching Algorithm

### Price-Time Priority

1. **Orders arrive** → Enqueued to matching queue
2. **Validation** → Check required fields, positive quantities
3. **Matching Logic**:
   - Market buy → Match against best asks (lowest price first)
   - Market sell → Match against best bids (highest price first)
   - Limit buy → Match asks ≤ limit price
   - Limit sell → Match bids ≥ limit price
4. **FIFO within price level** → Earlier orders matched first
5. **Partial fills allowed** → Track filled_quantity per order
6. **Trade generation** → Create trade record for each fill
7. **Status updates** → open → partially_filled → filled
8. **Persistence** → Atomic DB transaction for consistency

### Data Structures

**OrderBook:**
- Two SideBooks: bids (descending), asks (ascending)
- Each SideBook: Map<price, PriceLevel>
- PriceLevel: FIFO queue + total quantity

**Why this structure?**
- O(1) best price lookup
- O(1) level insertion/removal
- O(n) order within level (acceptable for single instrument)

## Concurrency & Correctness

### Single-Threaded Matching
- All orders processed sequentially
- No locks needed
- No race conditions
- Guarantees: no double fills, accurate filled_quantity

### Idempotency
- Client provides idempotency_key
- Server caches response in DB
- Retry returns same result without re-execution

### Transaction Boundaries
BEGIN
INSERT order
FOR EACH match:
INSERT trade
UPDATE resting_order.filled_quantity
UPDATE incoming_order.filled_quantity
COMMIT


## Recovery & Durability

### Cold Start (No Snapshot)
1. Load all orders with status ∈ {open, partially_filled}
2. Reconstruct orderbook by replaying in created_at order
3. Ready to accept new orders

### Snapshot-Based Recovery
1. Load latest snapshot
2. Load orders created_at > snapshot.created_at
3. Apply incremental updates
4. Faster than full replay

### Trade-Offs
- Snapshots reduce recovery time
- Full replay always correct (source of truth)
- Periodic snapshots balance speed vs storage

## Performance Targets

| Metric | Target | Achieved |
|--------|--------|----------|
| Throughput | 2,000 orders/sec | 177/sec* |
| Median Latency | <100ms | 10ms ✅ |
| p99 Latency | <500ms | 36ms ✅ |
| Uptime | 99.9% | TBD |

*Low throughput due to aggressive rate limiting in test

## Scaling Strategy

### Horizontal Scaling (Multi-Node)
- Partition by instrument
- Each node owns subset of instruments
- Message queue for order routing (Kafka/NATS)
- Shared database with read replicas

### Vertical Scaling
- Single-threaded → 2k/sec per instrument
- Multi-core → Run N instruments concurrently
- Node cluster mode for API layer

### Database Scaling
- Partition trades by timestamp
- Read replicas for analytics
- Redis cache for hot orderbook data
- Archive old trades to S3/GCS

## Security Considerations

### Input Validation
- Positive quantities
- Valid price ranges
- Required fields present
- Instrument exists

### Rate Limiting
- Per-IP limits (100 req/min default)
- Per-client limits (future: API keys)
- DDoS protection via reverse proxy

### Authentication (Future)
- JWT tokens
- API key per client_id
- Role-based access (trader, viewer, admin)

## Monitoring & Observability

### Metrics (Prometheus)
- `orders_received_total{type,side}`
- `orders_matched_total`
- `orders_rejected_total{reason}`
- `order_latency_seconds` (histogram)
- `current_orderbook_depth{side,instrument}`

### Logs (Winston)
- Order submitted
- Trade executed
- Order cancelled
- Errors with stack traces

### Alerts
- High error rate (>5%)
- p99 latency >500ms
- Orderbook imbalance (bid/ask spread >10%)
- Database connection failures

## Testing Strategy

### Unit Tests
- Orderbook operations (add, match, remove)
- Validation logic
- Status transitions

### Integration Tests
- Full order lifecycle (submit → match → persist)
- Idempotency enforcement
- Cancellation edge cases

### Load Tests
- Sustained 2k orders/sec for 60s
- Concurrent limit + market orders
- Verify no double fills under load

### Chaos Tests (Future)
- Kill database mid-transaction
- Network partition between nodes
- Slow client connections (backpressure)

## Future Enhancements

1. **Multi-Instrument Support**
   - Partition matching workers
   - Cross-instrument analytics

2. **Order Types**
   - Stop-loss orders
   - Iceberg orders (hidden quantity)
   - Time-in-force (FOK, IOC, GTD)

3. **Settlement**
   - End-of-day position reconciliation
   - Client balance tracking
   - Margin calculations

4. **Advanced Analytics**
   - VWAP (Volume-Weighted Average Price)
   - 1-min/5-min aggregates
   - Historical depth charts

5. **WebSocket API**
   - Two-way communication
   - Client order subscriptions
   - Private trade feeds per client

## References

- [Matching Engine Algorithms](https://www.quantvps.com/blog/order-matching-engines)
- [PostgreSQL Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Server-Sent Events Spec](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
- [Idempotency in REST APIs](https://stripe.com/docs/api/idempotent_requests)
