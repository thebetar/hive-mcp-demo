FROM oven/bun:1.4.5-slim
WORKDIR /app

# bun install needs every workspace package.json to match bun.lock.
COPY package.json bun.lock ./
COPY services/products/package.json services/products/
COPY services/reviews/package.json services/reviews/
COPY services/orders/package.json services/orders/
COPY gateway/package.json gateway/
COPY web/package.json web/
RUN bun install --frozen-lockfile --production --filter reviews

COPY services/reviews services/reviews
WORKDIR /app/services/reviews
ENV DATABASE_PATH=/data/reviews.db PORT=4002
EXPOSE 4002
CMD ["bun", "src/index.ts"]
