FROM node:22-alpine AS base
RUN apk add --no-cache openssl && corepack enable && corepack prepare pnpm@10.15.1 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/

RUN pnpm install --filter @krikbuzz/api... --frozen-lockfile=false

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @krikbuzz/shared build
RUN pnpm --filter @krikbuzz/api build

EXPOSE 4000
CMD ["sh", "-c", "until pnpm --filter @krikbuzz/api exec prisma db push --skip-generate; do echo 'retrying db push...'; sleep 2; done && node apps/api/dist/server.js"]
