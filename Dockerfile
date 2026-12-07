# Multi-stage build for efficient container size
# node:26-alpine multi-arch index pinned by digest, resolved from Docker Hub 2026-10-02 (Node 26.10.0). Re-resolve deliberately when bumping (security review S5).
FROM node:26.12.1-alpine@sha256:40cd011b55415bc894e45b02fdd5a5dfde056921b7d23a64c74f80497af48797 AS builder

ARG VERSION="unknown"
ARG COMMIT_SHA="unknown"
ARG BUILD_DATE="unknown"

WORKDIR /app

COPY package*.json ./

# No GitHub Packages dependency remains (node-datto-bcdr was dropped in
# favor of src/datto-api.ts), so this install needs no registry auth.
RUN npm ci --ignore-scripts
RUN npm audit signatures

COPY . .

RUN npm run build

RUN npm prune --omit=dev

# Production stage
FROM node:26.12.1-alpine@sha256:40cd011b55415bc894e45b02fdd5a5dfde056921b7d23a64c74f80497af48797 AS production
# Pick up Alpine security fixes published after the pinned base image was built.
RUN apk -U upgrade --no-cache

RUN addgroup -g 1001 -S datto && \
    adduser -S datto -u 1001 -G datto

WORKDIR /app

COPY package*.json ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules

RUN npm cache clean --force

RUN mkdir -p /app/logs && chown -R datto:datto /app

USER datto

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8080/health || exit 1

# 0.0.0.0 is safe here only because startup refuses to listen without a real
# CONDUIT_S2S_SECRET (empty values and known placeholders exit non-zero).
# AUTH_MODE=gateway never falls back to image env credentials.
ENV NODE_ENV=production
ENV MCP_TRANSPORT=http
ENV MCP_HTTP_PORT=8080
ENV MCP_HTTP_HOST=0.0.0.0
ENV AUTH_MODE=gateway

CMD ["node", "dist/index.js"]

ARG VERSION="unknown"
ARG COMMIT_SHA="unknown"
ARG BUILD_DATE="unknown"

LABEL maintainer="engineering@wyre.ai"
LABEL version="${VERSION}"
LABEL description="Datto BCDR MCP Server - Model Context Protocol server for Datto BCDR (Backup Portal)"
LABEL org.opencontainers.image.title="datto-bcdr-mcp"
LABEL org.opencontainers.image.description="Model Context Protocol server for Datto BCDR (Backup Portal)"
LABEL org.opencontainers.image.version="${VERSION}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.revision="${COMMIT_SHA}"
LABEL org.opencontainers.image.source="https://github.com/WYRE-AI/datto-bcdr-mcp"
LABEL org.opencontainers.image.documentation="https://github.com/WYRE-AI/datto-bcdr-mcp/blob/main/README.md"
LABEL org.opencontainers.image.url="https://github.com/WYRE-AI/datto-bcdr-mcp/pkgs/container/datto-bcdr-mcp"
LABEL org.opencontainers.image.vendor="Wyre Technology"
LABEL org.opencontainers.image.licenses="Apache-2.0"
LABEL io.modelcontextprotocol.server.name="io.github.WYRE-AI/datto-bcdr-mcp"
