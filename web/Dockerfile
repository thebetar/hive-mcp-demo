# Build from the repository root: docker build -f web/Dockerfile .
FROM oven/bun:1.4.5-slim
WORKDIR /app

# bun install needs every workspace package.json to match bun.lock;
# --filter then installs only what the web app needs.
COPY package.json bun.lock ./
COPY services/products/package.json services/products/
COPY services/reviews/package.json services/reviews/
COPY services/orders/package.json services/orders/
COPY gateway/package.json gateway/
COPY web/package.json web/
RUN bun install --frozen-lockfile --filter web

COPY tsconfig.base.json ./
COPY web web
WORKDIR /app/web
RUN bun run build

ENV HOST=0.0.0.0 PORT=4321 AUTH_DATABASE_PATH=/data/auth.db
EXPOSE 4321
CMD ["bun", "dist/server/entry.mjs"]
