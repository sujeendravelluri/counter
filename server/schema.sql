CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  public_id     TEXT    NOT NULL UNIQUE,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'agent', 'admin')),
  avatar_file   TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE products (
  id          INTEGER PRIMARY KEY,
  slug        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  category    TEXT    NOT NULL,
  blurb       TEXT    NOT NULL,
  specs_json  TEXT    NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise BETWEEN 100 AND 10000000),
  stock       INTEGER NOT NULL CHECK (stock >= 0),
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE carts (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  coupon_code TEXT
);

CREATE TABLE cart_items (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE coupons (
  id                 INTEGER PRIMARY KEY,
  code               TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  percent_off        INTEGER CHECK (percent_off BETWEEN 1 AND 90),
  flat_off_paise     INTEGER CHECK (flat_off_paise > 0),
  min_subtotal_paise INTEGER NOT NULL DEFAULT 0,
  max_redemptions    INTEGER NOT NULL CHECK (max_redemptions > 0),
  redeemed_count     INTEGER NOT NULL DEFAULT 0,
  expires_at         INTEGER,
  CHECK (redeemed_count BETWEEN 0 AND max_redemptions),
  CHECK ((percent_off IS NULL) != (flat_off_paise IS NULL))
);

CREATE TABLE orders (
  id              INTEGER PRIMARY KEY,
  public_id       TEXT    NOT NULL UNIQUE,
  user_id         INTEGER NOT NULL REFERENCES users(id),
  status          TEXT    NOT NULL CHECK (status IN ('pending_payment', 'paid', 'shipped', 'cancelled', 'refunded')),
  subtotal_paise  INTEGER NOT NULL CHECK (subtotal_paise > 0),
  discount_paise  INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  total_paise     INTEGER NOT NULL CHECK (total_paise > 0),
  coupon_code     TEXT,
  idempotency_key TEXT,
  created_at      INTEGER NOT NULL,
  paid_at         INTEGER,
  refunded_at     INTEGER,
  CHECK (discount_paise < subtotal_paise),
  CHECK (total_paise = subtotal_paise - discount_paise),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX orders_user ON orders(user_id, created_at);
CREATE INDEX orders_status ON orders(status, created_at);

CREATE TABLE order_items (
  order_id         INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       INTEGER NOT NULL REFERENCES products(id),
  name             TEXT    NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0),
  qty              INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10),
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE order_events (
  id       INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at       INTEGER NOT NULL,
  kind     TEXT    NOT NULL,
  detail   TEXT    NOT NULL
);
CREATE INDEX order_events_order ON order_events(order_id, at);

CREATE TABLE coupon_redemptions (
  coupon_id  INTEGER NOT NULL REFERENCES coupons(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (coupon_id, user_id)
);

CREATE TABLE payment_attempts (
  id              INTEGER PRIMARY KEY,
  order_id        INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  gateway_ref     TEXT    NOT NULL UNIQUE,
  method          TEXT    NOT NULL,
  amount_paise    INTEGER NOT NULL CHECK (amount_paise > 0),
  status          TEXT    NOT NULL CHECK (status IN ('processing', 'succeeded', 'failed')),
  failure_code    TEXT,
  failure_message TEXT,
  created_at      INTEGER NOT NULL,
  settled_at      INTEGER
);
CREATE INDEX payment_attempts_order ON payment_attempts(order_id, created_at);
CREATE INDEX payment_attempts_status ON payment_attempts(status, created_at);

CREATE TABLE payment_events (
  event_id    TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         INTEGER NOT NULL,
  actor_id   INTEGER,
  actor_role TEXT    NOT NULL,
  action     TEXT    NOT NULL,
  outcome    TEXT    NOT NULL CHECK (outcome IN ('ok', 'denied', 'failed', 'flagged', 'info')),
  subject    TEXT,
  detail     TEXT,
  plan_id    TEXT,
  prev_hash  TEXT    NOT NULL,
  hash       TEXT    NOT NULL
);
CREATE INDEX audit_actor ON audit_log(actor_id, id);

CREATE TABLE intent_plans (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  state      TEXT    NOT NULL CHECK (state IN ('planned', 'executed', 'expired')),
  body       TEXT    NOT NULL
);
