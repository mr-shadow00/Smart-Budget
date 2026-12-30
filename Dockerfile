# Node 22.13+ includes the built-in node:sqlite module used by Smart Budget.
FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data

# Install only production dependencies, using the committed lockfile for
# reproducible image builds.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force

# Runtime application files only. Persistent data is mounted at /app/data.
COPY server ./server
COPY public ./public

# The app creates /app/data with restrictive permissions at startup. Leave
# ownership/permissions of a CasaOS bind-mounted data directory to its owner.
RUN mkdir -p /app/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

STOPSIGNAL SIGTERM
CMD ["node", "server/index.js"]
