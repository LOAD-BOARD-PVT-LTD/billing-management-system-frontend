FROM node:22-bookworm-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_ENABLE_GENERAL_BILLING=true
ARG NEXT_PUBLIC_TQMS_BASE_URL=https://tqms.bitspanda.com
ARG NEXT_PUBLIC_ENABLE_PROJECTED_API=true

ENV NEXT_PUBLIC_ENABLE_GENERAL_BILLING=$NEXT_PUBLIC_ENABLE_GENERAL_BILLING \
    NEXT_PUBLIC_TQMS_BASE_URL=$NEXT_PUBLIC_TQMS_BASE_URL \
    NEXT_PUBLIC_ENABLE_PROJECTED_API=$NEXT_PUBLIC_ENABLE_PROJECTED_API \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 nextjs \
    && useradd --system --uid 10001 --gid nextjs --home-dir /app --no-create-home nextjs

ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nextjs /app/public ./public

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "server.js"]
