const pool = require('../config/database');
const { topOfBook } = require('../engine/matchingEngine');
const logger = require('../utils/logger');

async function saveSnapshot(instrument = 'BTC-USD') {
  try {
    const snapshot = topOfBook(100); // top 100 levels
    const snapshotData = {
      bids: snapshot.bids,
      asks: snapshot.asks,
      timestamp: new Date().toISOString()
    };

    const { rows } = await pool.query(
      `INSERT INTO orderbook_snapshots (instrument, snapshot_data, created_at)
       VALUES ($1, $2, NOW())
       RETURNING snapshot_id, created_at`,
      [instrument, JSON.stringify(snapshotData)]
    );

    logger.info('Orderbook snapshot saved', { snapshot_id: rows[0].snapshot_id });
    return rows[0];
  } catch (error) {
    logger.error('Error saving snapshot', { error: error.message });
    throw error;
  }
}

async function getLatestSnapshot(instrument = 'BTC-USD') {
  const { rows } = await pool.query(
    `SELECT snapshot_id, instrument, snapshot_data, created_at
     FROM orderbook_snapshots
     WHERE instrument = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [instrument]
  );
  return rows[0] || null;
}

module.exports = { saveSnapshot, getLatestSnapshot };
