# space-hub backend image (B7 design 6). Build from the repository root:
#   docker build -f backend/Dockerfile -t space-hub-backend .
# Runs with a read-only root filesystem, UID 10001 and /tmp only. Settings come from environment variables at run time.
# The same image runs the API and the one-off Jobs (dist/scripts/prod-*.js). Nothing here migrates on start.
ARG NODE_IMAGE=node:24.22.2-alpine

FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
RUN corepack enable
WORKDIR /app
COPY backend/package.json backend/pnpm-lock.yaml backend/.npmrc ./

FROM base AS build
RUN pnpm install --frozen-lockfile
RUN pnpm --config.ignore-scripts=false rebuild @prisma/engines
COPY backend/ ./
# Placeholder only: generate reads the schema and never connects.
RUN MIGRATION_DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build node_modules/.bin/prisma generate \
  && pnpm run build \
  && rm -rf dist/tests dist/prisma

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod
RUN pnpm --config.ignore-scripts=false rebuild @prisma/engines

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY backend/package.json backend/prisma.config.ts ./
COPY backend/prisma/schema.prisma prisma/schema.prisma
COPY backend/prisma/migrations prisma/migrations
USER 10001
ENV NODE_ENV=production HOME=/tmp
EXPOSE 8080
CMD ["node", "dist/src/main.js"]
