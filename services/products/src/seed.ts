import type { Database } from "bun:sqlite";
import { faker } from "@faker-js/faker";

// The reviews service seeds reviews for p1..p12, so keep these two in sync.
const productCount = 12;

export function seedProducts(db: Database) {
  // A fixed seed makes faker return the same products on every run and in every container.
  faker.seed(2026);
  // Unique names, so people and agents can tell the products apart by name.
  const names = faker.helpers.uniqueArray(faker.commerce.productName, productCount);

  const insert = db.prepare(
    "INSERT INTO products (id, name, description, price_cents, category) VALUES (?, ?, ?, ?, ?)",
  );
  for (let number = 1; number <= productCount; number++) {
    // faker returns the price as a string like "74.59"; we store whole cents.
    const priceCents = Math.round(Number(faker.commerce.price({ min: 5, max: 150 })) * 100);
    insert.run(
      `p${number}`,
      names[number - 1],
      faker.commerce.productDescription(),
      priceCents,
      faker.commerce.department(),
    );
  }
  console.log(`Seeded ${productCount} products`);
}
