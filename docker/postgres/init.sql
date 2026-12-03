-- Inicialización opcional: tablas de ejemplo para Data Explorer
-- Este archivo se ejecuta automáticamente en el primer arranque de PostgreSQL si existe

CREATE SCHEMA IF NOT EXISTS orders;
CREATE SCHEMA IF NOT EXISTS collections;
CREATE SCHEMA IF NOT EXISTS ledger;

-- Tabla de ejemplo: Payment Events
CREATE TABLE IF NOT EXISTS orders.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(100) UNIQUE NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payload JSONB,
  processed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_events_event_id ON orders.events(event_id);
CREATE INDEX IF NOT EXISTS idx_events_type ON orders.events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON orders.events(timestamp DESC);

-- Tabla de ejemplo: Collection Records
CREATE TABLE IF NOT EXISTS collections.records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number VARCHAR(100) UNIQUE NOT NULL,
  status VARCHAR(50) NOT NULL,
  amount DECIMAL(19, 2),
  timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  metadata JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_records_reference ON collections.records(reference_number);
CREATE INDEX IF NOT EXISTS idx_records_status ON collections.records(status);

-- Tabla de ejemplo: Ledger Entries
CREATE TABLE IF NOT EXISTS ledger.entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id VARCHAR(100) UNIQUE NOT NULL,
  account_id VARCHAR(100) NOT NULL,
  debit_amount DECIMAL(19, 2),
  credit_amount DECIMAL(19, 2),
  timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_entries_transaction ON ledger.entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_entries_account ON ledger.entries(account_id);
CREATE INDEX IF NOT EXISTS idx_entries_timestamp ON ledger.entries(timestamp DESC);

-- Insertar datos de ejemplo
INSERT INTO orders.events (event_id, event_type, payload)
VALUES
  ('evt_001', 'payment.initiated', '{"amount": 100.00, "currency": "USD"}'),
  ('evt_002', 'payment.completed', '{"amount": 100.00, "currency": "USD", "reference": "ref_123"}'),
  ('evt_003', 'payment.failed', '{"amount": 50.00, "error": "insufficient_funds"}')
ON CONFLICT DO NOTHING;

INSERT INTO collections.records (reference_number, status, amount, metadata)
VALUES
  ('COL_001', 'pending', 1000.00, '{"batch": "batch_001"}'),
  ('COL_002', 'completed', 2000.00, '{"batch": "batch_001"}'),
  ('COL_003', 'failed', 500.00, '{"batch": "batch_002", "error": "validation_failed"}')
ON CONFLICT DO NOTHING;

INSERT INTO ledger.entries (transaction_id, account_id, debit_amount, credit_amount, description)
VALUES
  ('txn_001', 'acc_100', 1000.00, NULL, 'Payment debit'),
  ('txn_002', 'acc_200', NULL, 1000.00, 'Payment credit'),
  ('txn_003', 'acc_100', 500.00, NULL, 'Refund debit'),
  ('txn_004', 'acc_300', NULL, 500.00, 'Refund credit')
ON CONFLICT DO NOTHING;
