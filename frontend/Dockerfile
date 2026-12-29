# space-hub frontend image (B7 design 6). Build from the repository root:
#   docker build -f frontend/Dockerfile -t space-hub-frontend .
# Static files only. The ingress sends /api to the backend, so nginx never proxies it.
ARG NODE_IMAGE=node:24.22.2-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.6-alpine

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/.npmrc ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm run build

FROM ${NGINX_IMAGE} AS runtime
COPY frontend/config/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 10001
EXPOSE 8080
# The base entrypoint rewrites files under /etc, which is read-only in production.
ENTRYPOINT ["nginx", "-g", "daemon off;"]
