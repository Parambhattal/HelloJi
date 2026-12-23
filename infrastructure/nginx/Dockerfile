# The web app, the admin app and the reverse proxy in one image. Build from the repository root.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
RUN npm ci --include-workspace-root -w @helloji/web -w @helloji/admin -w @helloji/ui -w @helloji/validation -w @helloji/shared-config -w @helloji/shared-types --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
COPY apps/admin apps/admin
RUN npm run build -w @helloji/web && npm run build -w @helloji/admin

FROM nginx:1.28-alpine
COPY infrastructure/nginx/snippets /etc/nginx/snippets
COPY infrastructure/nginx/helloji.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist /srv/web
COPY --from=build /app/apps/admin/dist /srv/admin
HEALTHCHECK --interval=10s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/nginx-health || exit 1
