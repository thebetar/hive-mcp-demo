import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { seedReviews } from "./seed.ts";

const databasePath = process.env.DATABASE_PATH ?? "./data/reviews.db";
mkdirSync(dirname(databasePath), { recursive: true });

export const db = new Database(databasePath);

db.exec(`
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    rating INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL
  )
`);

const { count } = db.prepare("SELECT COUNT(*) AS count FROM reviews").get() as { count: number };
if (count === 0) {
  seedReviews(db);
}
