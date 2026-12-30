# syntax=docker/dockerfile:1.18
# Builds a standalone Node server. Vercel does not use this file.
# Base images are pinned by digest; Dependabot proposes updates.

FROM node:22-trixie-slim@sha256:45721e27b64d8e502e2f73c1662ecc4ec1e21da6c750402cbff7b508b4e42298 AS build
WORKDIR /app
ENV CI=1
# Install scripts stay off: every native package used here (sharp, esbuild, rolldown) ships prebuilt.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY . .
# Without this, @lovable.dev/vite-tanstack-config builds for Cloudflare.
ENV NITRO_PRESET=node-server
RUN npm run build && find .output -name '*.map' -delete

FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:985b7a195968208e02e7af9713e0941b395b71a0cc861f218991076a73a28533 AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# Owned by root, so the running process cannot change its own code.
COPY --from=build --chown=0:0 /app/.output ./
USER 65532:65532
EXPOSE 3000
# The image has no shell or curl; Node checks the homepage itself.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["server/index.mjs"]
