FROM node:24-bookworm-slim
WORKDIR /app

# Keep Linux dependencies in the image, separate from the host's node_modules.
RUN corepack enable
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ ./patches/
COPY packages/backend/package.json packages/backend/
COPY packages/frontend/package.json packages/frontend/
COPY packages/types/package.json packages/types/
RUN --mount=type=cache,id=starquery-pnpm,target=/pnpm/store \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install --frozen-lockfile --store-dir=/pnpm/store \
      --filter backend --filter frontend

COPY packages/backend/tsconfig.json packages/backend/
COPY packages/frontend/tsconfig*.json packages/frontend/tailwind.config.ts packages/frontend/
ENV PATH="/app/node_modules/.bin:${PATH}"
