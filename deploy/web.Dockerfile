FROM node:24-alpine
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @yolla/web --include-workspace-root
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w @yolla/web
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "run", "start", "-w", "@yolla/web", "--", "-H", "0.0.0.0", "-p", "3000"]
