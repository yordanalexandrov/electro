# The server and the built frontend in one image (spec #27, §4.6). Node runs the
# TypeScript sources directly; the layout under /app matches the repo, so the
# default paths in server/src/config.ts point at /app/data and /app/web/dist.
FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile
COPY shared shared
COPY web web
RUN pnpm build

FROM node:24-slim
WORKDIR /app
RUN corepack enable
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --prod --filter @electro/server... \
  && chown node:node /app
COPY shared/src shared/src
COPY server/src server/src
COPY --from=build /app/web/dist web/dist
USER node
EXPOSE 18097
CMD ["node", "server/src/main.ts"]
