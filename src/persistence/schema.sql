-- Orders table
CREATE TABLE IF NOT EXISTS orders (
    order_id VARCHAR(255) PRIMARY KEY,
    client_id VARCHAR(255) NOT NULL,
    instrument VARCHAR(50) NOT NULL,
    side VARCHAR(10) NOT NULL CHECK (side IN ('buy', 'sell')),
    type VARCHAR(10) NOT NULL CHECK (type IN ('limit', 'market')),
    price NUMERIC(20, 8),
    quantity NUMERIC(20, 8) NOT NULL,
    filled_quantity NUMERIC(20, 8) DEFAULT 0,
    status VARCHAR(20) NOT NULL CHECK (status IN ('open', 'partially_filled', 'filled', 'cancelled', 'rejected')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for orders table
CREATE INDEX IF NOT EXISTS idx_instrument_status ON orders (instrument, status);
CREATE INDEX IF NOT EXISTS idx_client_id ON orders (client_id);
CREATE INDEX IF NOT EXISTS idx_created_at ON orders (created_at);


-- Trades table
CREATE TABLE IF NOT EXISTS trades (
    trade_id VARCHAR(255) PRIMARY KEY,
    buy_order_id VARCHAR(255) NOT NULL,
    sell_order_id VARCHAR(255) NOT NULL,
    instrument VARCHAR(50) NOT NULL,
    price NUMERIC(20, 8) NOT NULL,
    quantity NUMERIC(20, 8) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (buy_order_id) REFERENCES orders(order_id),
    FOREIGN KEY (sell_order_id) REFERENCES orders(order_id)
);

-- Indexes for trades table
CREATE INDEX IF NOT EXISTS idx_instrument_created_trades ON trades (instrument, created_at);
CREATE INDEX IF NOT EXISTS idx_buy_order ON trades (buy_order_id);
CREATE INDEX IF NOT EXISTS idx_sell_order ON trades (sell_order_id);


-- Orderbook snapshots table
CREATE TABLE IF NOT EXISTS orderbook_snapshots (
    snapshot_id SERIAL PRIMARY KEY,
    instrument VARCHAR(50) NOT NULL,
    snapshot_data JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for orderbook_snapshots table
-- Note: I renamed this index to avoid a name conflict with the one for the trades table
CREATE INDEX IF NOT EXISTS idx_instrument_created_snapshots ON orderbook_snapshots (instrument, created_at);


-- Idempotency keys table
CREATE TABLE IF NOT EXISTS idempotency_keys (
    idempotency_key VARCHAR(255) PRIMARY KEY,
    order_id VARCHAR(255) NOT NULL,
    response_data JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for idempotency_keys table
-- Note: I renamed this index to avoid a name conflict
CREATE INDEX IF NOT EXISTS idx_created_at_idempotency ON idempotency_keys (created_at);