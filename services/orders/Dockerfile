FROM oven/bun:1.4.5-slim
WORKDIR /app

# bun install needs every workspace package.json to match bun.lock.
COPY package.json bun.lock ./
COPY services/products/package.json services/products/
COPY services/reviews/package.json services/reviews/
COPY services/orders/package.json services/orders/
COPY gateway/package.json gateway/
COPY web/package.json web/
RUN bun install --frozen-lockfile --production --filter orders

COPY services/orders services/orders
WORKDIR /app/services/orders
ENV DATABASE_PATH=/data/orders.db PORT=4003
EXPOSE 4003
CMD ["bun", "src/index.ts"]
