CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL,
 hash TEXT, bot INTEGER NOT NULL, rating REAL
);
CREATE TABLE IF NOT EXISTS locations (
 uid INTEGER PRIMARY KEY REFERENCES users(id), stop INTEGER NOT NULL, online INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rides (
 id INTEGER PRIMARY KEY, rider INTEGER NOT NULL REFERENCES users(id),
 driver INTEGER REFERENCES users(id), pickup INTEGER NOT NULL, destination INTEGER NOT NULL,
 origin INTEGER, fare INTEGER NOT NULL, status TEXT NOT NULL, demo INTEGER NOT NULL,
 paid INTEGER NOT NULL, created BIGINT NOT NULL, changed BIGINT NOT NULL, skipped TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS busy_driver ON rides(driver) WHERE status NOT IN ('Completed','Cancelled');
CREATE UNIQUE INDEX IF NOT EXISTS busy_rider ON rides(rider) WHERE status NOT IN ('Completed','Cancelled');
CREATE TABLE IF NOT EXISTS trip_prices (
 ride_id INTEGER PRIMARY KEY REFERENCES rides(id), details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payment_attempts (
 ref TEXT PRIMARY KEY, ride_id INTEGER NOT NULL REFERENCES rides(id),
 outcome TEXT NOT NULL CHECK(outcome IN ('Paid','Failed')),
 created_ms BIGINT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS single_payment ON payment_attempts(ride_id) WHERE outcome='Paid';

CREATE TABLE IF NOT EXISTS dispatch_quotes (
 uid INTEGER PRIMARY KEY REFERENCES users(id), quote_id TEXT NOT NULL, details TEXT NOT NULL, expires BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS dispatch_unique_name ON users (LOWER(name));
CREATE INDEX IF NOT EXISTS rider_page ON rides(rider,id DESC);
CREATE INDEX IF NOT EXISTS driver_page ON rides(driver,id DESC);
CREATE INDEX IF NOT EXISTS rider_due ON rides(rider,id DESC) WHERE status='Completed' AND paid=0;
CREATE INDEX IF NOT EXISTS dispatch_rider_history ON rides (rider);
CREATE INDEX IF NOT EXISTS dispatch_driver_history ON rides (driver);
CREATE INDEX IF NOT EXISTS dispatch_pending ON rides (status,demo) WHERE status NOT IN ('Completed','Cancelled');
CREATE INDEX IF NOT EXISTS dispatch_ride_payments ON payment_attempts (ride_id);

CREATE TABLE IF NOT EXISTS request_limits (
 bucket TEXT PRIMARY KEY, expires BIGINT NOT NULL, hits INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS request_limits_expiry ON request_limits(expires);
