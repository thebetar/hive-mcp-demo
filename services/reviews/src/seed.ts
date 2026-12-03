import type { Database } from "bun:sqlite";
import { faker } from "@faker-js/faker";

// The products service seeds p1..p12, so keep these two in sync.
const productCount = 12;

// Faker has no review texts, so it picks one of these, matching the rating.
const commentsByRating: Record<number, string[]> = {
  1: ["Broke after a week. Not worth the money.", "Very disappointed, I sent it back."],
  2: ["Not great, I expected more for this price.", "It works, but it feels cheap."],
  3: ["It's okay. Does the job, nothing special.", "Decent, but the description promised more."],
  4: ["Good quality and arrived quickly.", "Happy with it, would buy again."],
  5: ["Excellent! Exactly what I was looking for.", "Love it, already recommended it to friends."],
};

export function seedReviews(db: Database) {
  // A fixed seed makes faker return the same reviews on every run and in every container.
  faker.seed(2026);

  const insert = db.prepare(
    "INSERT INTO reviews (product_id, user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  let reviewCount = 0;
  for (let number = 1; number <= productCount; number++) {
    // betweens() returns sorted dates, so the newest review also gets the highest id.
    // The dates are fixed (not relative to today) to keep the data identical on every run.
    const dates = faker.date.betweens({
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-11-30T00:00:00.000Z",
      count: faker.number.int({ min: 1, max: 4 }),
    });
    for (const date of dates) {
      // Most reviews in real shops are positive, so 4 and 5 are the most likely ratings.
      const rating = faker.helpers.weightedArrayElement([
        { weight: 1, value: 1 },
        { weight: 1, value: 2 },
        { weight: 3, value: 3 },
        { weight: 5, value: 4 },
        { weight: 5, value: 5 },
      ]);
      // These users do not exist in the web app, so their reviews are nobody's "own" data.
      const seededUserId = faker.string.uuid();
      const comment = faker.helpers.arrayElement(commentsByRating[rating]);
      insert.run(`p${number}`, seededUserId, rating, comment, date.toISOString());
      reviewCount++;
    }
  }
  console.log(`Seeded ${reviewCount} reviews`);
}
