import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { seedProducts } from "./seed.ts";

const databasePath = process.env.DATABASE_PATH ?? "./data/products.db";
mkdirSync(dirname(databasePath), { recursive: true });

export const db = new Database(databasePath);

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    category TEXT NOT NULL
  )
`);

const { count } = db.prepare("SELECT COUNT(*) AS count FROM products").get() as { count: number };
if (count === 0) {
  seedProducts(db);
}
