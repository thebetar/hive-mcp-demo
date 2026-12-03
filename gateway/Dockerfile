# Build from the repository root: docker build -f gateway/Dockerfile .
# The stock Hive Gateway image does not ship @graphql-hive/plugin-mcp, so we
# install the gateway and the plugin ourselves on the Bun image.
FROM oven/bun:1.4.5-slim
WORKDIR /app

# bun install needs every workspace package.json to match bun.lock;
# --filter then installs only what the gateway needs.
COPY package.json bun.lock ./
COPY services/products/package.json services/products/
COPY services/reviews/package.json services/reviews/
COPY services/orders/package.json services/orders/
COPY gateway/package.json gateway/
COPY web/package.json web/
RUN bun install --frozen-lockfile --filter gateway

# Compose the supergraph from the subgraph schema files.
COPY services/products/src/schema.graphql services/products/src/
COPY services/reviews/src/schema.graphql services/reviews/src/
COPY services/orders/src/schema.graphql services/orders/src/
COPY tsconfig.base.json ./
COPY gateway gateway
WORKDIR /app/gateway
RUN bun run compose

EXPOSE 4000
CMD ["bun", "run", "start"]
