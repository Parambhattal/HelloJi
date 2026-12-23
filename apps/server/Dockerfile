# Build from the repository root: docker build -f apps/server/Dockerfile --target runtime .
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
RUN npm ci -w @helloji/server -w @helloji/validation -w @helloji/shared-config -w @helloji/shared-types --no-audit --no-fund

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/server apps/server
RUN npm run db:generate && npm run build -w @helloji/server

# Applies migrations and adds the starting interests, then exits.
FROM build AS migrate
USER node
WORKDIR /app/apps/server
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/seed.js"]

FROM build AS pruned
RUN npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/apps/server
COPY --from=pruned /app/node_modules /app/node_modules
COPY --from=pruned /app/apps/server/package.json ./
COPY --from=build /app/apps/server/dist ./dist
USER node
EXPOSE 5000 9100
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
