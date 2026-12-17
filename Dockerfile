FROM node:22.14.0-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@12.29.0

FROM base AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN pnpm --filter @nodus/server build \
  && pnpm --filter @nodus/web build \
  && pnpm --filter @nodus/server --prod deploy /app/prod \
  && pnpm exec tsc -p packages/shared/tsconfig.json --noEmit false --outDir /app/prod/node_modules/@nodus/shared/dist \
  && node -e "const fs=require('fs'),p='/app/prod/node_modules/@nodus/shared/package.json',j=JSON.parse(fs.readFileSync(p,'utf8'));j.main='./dist/index.js';fs.writeFileSync(p,JSON.stringify(j,null,2));"

FROM node:22.14.0-bookworm-slim AS runner
WORKDIR /app

RUN groupadd --system --gid 1001 nodus \
  && useradd --system --uid 1001 --gid nodus nodus \
  && mkdir -p /app/data \
  && chown -R nodus:nodus /app

COPY --from=build --chown=nodus:nodus /app/prod /app
COPY --from=build --chown=nodus:nodus /app/apps/server/dist /app/dist
COPY --from=build --chown=nodus:nodus /app/apps/server/drizzle /app/drizzle
COPY --from=build --chown=nodus:nodus /app/apps/web/dist /app/web-dist

USER nodus

ENV NODE_ENV=production \
    APP_MODE=local \
    HOST=0.0.0.0 \
    PORT=3001 \
    LOCAL_DATA_DIR=/app/data \
    WEB_DIST_DIR=/app/web-dist

VOLUME ["/app/data"]
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
