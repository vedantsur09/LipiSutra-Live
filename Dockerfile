# ─────────────────────────────────────────────
# Stage 1: Build Frontend
# ─────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency files first (layer caching)
COPY package.json package-lock.json ./

RUN npm ci

# Pass client-safe VITE_* variables at build time
ARG VITE_MAPS_KEY=""
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_STORAGE_BUCKET=""
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=""
ARG VITE_FIREBASE_APP_ID=""

ENV VITE_MAPS_KEY=$VITE_MAPS_KEY \
    VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET \
    VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID

# Copy source files
COPY . .

# Build production bundle
RUN npm run build

# ─────────────────────────────────────────────
# Stage 2: API Proxy Runtime (Non-Root Node)
# ─────────────────────────────────────────────
FROM node:20-alpine AS api

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && chown -R node:node /app

COPY --chown=node:node server.js ./
COPY --chown=node:node api ./api

USER node

ENV NODE_ENV=production \
    PORT=3001

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/healthz >/dev/null 2>&1 || exit 1

CMD ["node", "server.js"]

# ─────────────────────────────────────────────
# Stage 3: Serve Frontend + Proxy /api with Unprivileged Nginx
# ─────────────────────────────────────────────
FROM nginxinc/nginx-unprivileged:1.27-alpine AS production

# Copy custom nginx config and shared security headers snippet
COPY --chown=101:101 nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --chown=101:101 nginx.conf /etc/nginx/conf.d/default.conf

# Copy built app from builder stage
COPY --chown=101:101 --from=builder /app/dist /usr/share/nginx/html

# Unprivileged nginx listens on port 8080
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
