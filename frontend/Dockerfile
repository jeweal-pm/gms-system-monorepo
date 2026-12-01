FROM node:24.22.1-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json frontend/package.json
COPY backend-api-auth/package.json backend-api-auth/package.json
COPY backend-api-master/package.json backend-api-master/package.json
COPY packages/gms-storage/package.json packages/gms-storage/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @gms/storage build
RUN pnpm --filter @gem-crm/backend-api-auth db:generate
RUN pnpm --filter @gem-crm/backend-api-master db:generate
RUN pnpm --filter frontend build
EXPOSE 3000
CMD ["pnpm", "--filter", "frontend", "start"]
