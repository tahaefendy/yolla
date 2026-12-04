FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --workspace @yolla/api --workspace @yolla/core
COPY packages packages
COPY apps/api/src apps/api/src
COPY db db
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 4000
CMD ["node", "apps/api/src/main.ts"]
