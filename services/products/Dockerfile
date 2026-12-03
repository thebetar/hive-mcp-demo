# Build from the repository root: docker build -f services/products/Dockerfile .
FROM oven/bun:1.4.5-slim
WORKDIR /app

# bun install needs every workspace package.json to match bun.lock;
# --filter then installs only what this service needs.
COPY package.json bun.lock ./
COPY services/products/package.json services/products/
COPY services/reviews/package.json services/reviews/
COPY services/orders/package.json services/orders/
COPY gateway/package.json gateway/
COPY web/package.json web/
RUN bun install --frozen-lockfile --production --filter products

COPY services/products services/products
WORKDIR /app/services/products
ENV DATABASE_PATH=/data/products.db PORT=4001
EXPOSE 4001
# Bun runs TypeScript directly, so there is no build step.
CMD ["bun", "src/index.ts"]
