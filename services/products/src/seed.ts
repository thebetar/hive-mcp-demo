import type { Database } from "bun:sqlite";

const products = [
  {
    id: "p1",
    name: "Espresso beans",
    description: "1 kg of dark roasted espresso beans.",
    priceCents: 2495,
    category: "coffee",
  },
  {
    id: "p2",
    name: "Filter coffee",
    description: "500 g of light roasted beans for filter coffee.",
    priceCents: 1295,
    category: "coffee",
  },
  {
    id: "p3",
    name: "Moka pot",
    description: "Classic aluminium stovetop coffee maker for 6 cups.",
    priceCents: 3450,
    category: "gear",
  },
  {
    id: "p4",
    name: "Hand grinder",
    description: "Ceramic burr grinder with adjustable grind size.",
    priceCents: 5900,
    category: "gear",
  },
  {
    id: "p5",
    name: "Pour-over dripper",
    description: "Porcelain dripper, fits size 02 filters.",
    priceCents: 2200,
    category: "gear",
  },
  {
    id: "p6",
    name: "Paper filters",
    description: "Pack of 100 size 02 paper filters.",
    priceCents: 650,
    category: "supplies",
  },
  { id: "p7", name: "Coffee mug", description: "Stoneware mug, 300 ml.", priceCents: 1500, category: "supplies" },
  { id: "p8", name: "Green tea", description: "100 g of Japanese sencha.", priceCents: 990, category: "tea" },
];

export function seedProducts(db: Database) {
  const insert = db.prepare(
    "INSERT INTO products (id, name, description, price_cents, category) VALUES (?, ?, ?, ?, ?)",
  );
  for (const product of products) {
    insert.run(product.id, product.name, product.description, product.priceCents, product.category);
  }
  console.log(`Seeded ${products.length} products`);
}
