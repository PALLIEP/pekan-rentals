PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 salt TEXT NOT NULL, password_hash TEXT NOT NULL, blocked INTEGER NOT NULL DEFAULT 0,
 role TEXT NOT NULL CHECK(role IN ('guest','owner','moderator','manager'))
);
CREATE TABLE IF NOT EXISTS sessions (
 hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recovery_codes (
 user_id INTEGER PRIMARY KEY REFERENCES users(id), hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
 id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
 title TEXT NOT NULL, city TEXT NOT NULL, district TEXT NOT NULL DEFAULT '',
 type TEXT NOT NULL CHECK(type IN ('studio','flat','house')), address TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 1000000), guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 30),
 fee INTEGER NOT NULL DEFAULT 0 CHECK(fee>=0), discount INTEGER NOT NULL DEFAULT 0 CHECK(discount BETWEEN 0 AND 90),
 amenities TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, rules TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL CHECK(status IN ('pending','published','hidden','archived'))
);
CREATE INDEX IF NOT EXISTS properties_public ON properties(status,city,price);
CREATE TABLE IF NOT EXISTS photos (
 id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), url TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS availability_blocks (
 id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), starts TEXT NOT NULL, ends TEXT NOT NULL,
 CHECK(starts<ends)
);
CREATE TABLE IF NOT EXISTS nightly_rates (
 property_id INTEGER NOT NULL REFERENCES properties(id), day TEXT NOT NULL, price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 1000000),
 PRIMARY KEY(property_id,day)
);
CREATE TABLE IF NOT EXISTS bookings (
 id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id), guest_id INTEGER NOT NULL REFERENCES users(id),
 check_in TEXT NOT NULL, check_out TEXT NOT NULL, guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 30),
 total INTEGER NOT NULL CHECK(total>0), status TEXT NOT NULL CHECK(status IN ('pending','confirmed','rejected','paid','cancelled','completed')),
 retained INTEGER NOT NULL DEFAULT 0, reminded INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
 CHECK(check_in<check_out)
);
CREATE INDEX IF NOT EXISTS bookings_dates ON bookings(property_id,status,check_in,check_out);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_request ON bookings(guest_id,property_id,check_in,check_out) WHERE status IN ('pending','confirmed','paid');
CREATE TABLE IF NOT EXISTS payments (
 id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL CHECK(amount>0),
 status TEXT NOT NULL CHECK(status IN ('paid','failed','refunded')), refund_amount INTEGER, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS booking_status_log (
 id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), actor_id INTEGER REFERENCES users(id),
 old_status TEXT, new_status TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), message TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(user_id,seen);
CREATE TABLE IF NOT EXISTS reviews (
 id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id), rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment TEXT NOT NULL
);
