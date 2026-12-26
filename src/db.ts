import './env.js';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = process.env.DATABASE_PATH ?? './data/twiggy.db';
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  diet TEXT NOT NULL,
  allergens TEXT NOT NULL,
  city TEXT NOT NULL,
  budget REAL NOT NULL,
  address TEXT NOT NULL,
  lat REAL,
  lng REAL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  description TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rating REAL NOT NULL,
  is_open INTEGER NOT NULL,
  price_band INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  veg_type TEXT NOT NULL,
  jain_friendly INTEGER NOT NULL,
  spice_level INTEGER NOT NULL,
  allergens TEXT NOT NULL,
  price REAL NOT NULL,
  prep_minutes INTEGER NOT NULL,
  rating REAL NOT NULL,
  FOREIGN KEY(restaurant_id) REFERENCES restaurants(id)
);
CREATE TABLE IF NOT EXISTS carts (
  user_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  budget_limit REAL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id TEXT NOT NULL,
  dish_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  PRIMARY KEY(user_id, dish_id),
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(dish_id) REFERENCES dishes(id)
);
CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  total REAL NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  total REAL NOT NULL,
  eta_minutes INTEGER NOT NULL,
  items TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_sessions (
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  pending_confirmation_id TEXT,
  pending_total REAL,
  approval_stage INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, session_id),
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT,
  tool_calls TEXT,
  tool_call_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_restaurants_city_open_rating ON restaurants(city, is_open, rating DESC);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_price ON dishes(restaurant_id, price);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(user_id, session_id, id DESC);
`);

const cartColumns = db
  .prepare('PRAGMA table_info(carts)')
  .all() as Array<{ name: string }>;
if (!cartColumns.some((column) => column.name === 'budget_limit')) {
  db.exec('ALTER TABLE carts ADD COLUMN budget_limit REAL');
}

const confirmationColumns = db
  .prepare('PRAGMA table_info(confirmations)')
  .all() as Array<{ name: string }>;
if (!confirmationColumns.some((column) => column.name === 'first_approved_at')) {
  db.exec('ALTER TABLE confirmations ADD COLUMN first_approved_at INTEGER');
}

function seed(file: string, table: 'restaurants' | 'dishes') {
  const filePath = path.resolve('1797832421911-twiggy_genie_v1/twiggy_genie_v1', file);
  if (!fs.existsSync(filePath)) throw new Error(`Dataset file not found: ${filePath}`);
  const records = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>[];
  if (table === 'restaurants') {
    const insert = db.prepare('INSERT OR IGNORE INTO restaurants VALUES (@id,@name,@city,@cuisine,@description,@lat,@lng,@rating,@is_open,@price_band)');
    const tx = db.transaction((rows: Record<string, unknown>[]) => rows.forEach(row => insert.run({ ...row, is_open: row.is_open ? 1 : 0 })));
    tx(records);
  } else {
    const insert = db.prepare('INSERT OR IGNORE INTO dishes VALUES (@id,@restaurant_id,@name,@veg_type,@jain_friendly,@spice_level,@allergens,@price,@prep_minutes,@rating)');
    const tx = db.transaction((rows: Record<string, unknown>[]) => rows.forEach(row => insert.run({ ...row, allergens: JSON.stringify(row.allergens ?? []), jain_friendly: row.jain_friendly ? 1 : 0 })));
    tx(records);
  }
  return records.length;
}
const restaurantCount = Number((db.prepare('SELECT count(*) n FROM restaurants').get() as { n: number }).n);
const dishCount = Number((db.prepare('SELECT count(*) n FROM dishes').get() as { n: number }).n);
if (restaurantCount === 0) seed('restaurants.json', 'restaurants');
if (dishCount === 0) seed('dishes.json', 'dishes');

const seededRestaurants = Number(
  (db.prepare('SELECT count(*) AS count FROM restaurants').get() as { count: number })
    .count,
);
const seededDishes = Number(
  (db.prepare('SELECT count(*) AS count FROM dishes').get() as { count: number })
    .count,
);
if (seededRestaurants !== 120 || seededDishes !== 3000) {
  throw new Error(
    `Unexpected catalogue size: ${seededRestaurants} restaurants and ${seededDishes} dishes. Expected 120 and 3,000.`,
  );
}
