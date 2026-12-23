# صورة واحدة للتطبيق والعامل الخلفي والترحيلات؛ الأمر يحدد الدور (انظر docker-compose.yml).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/agent/package.json packages/agent/
COPY packages/queue/package.json packages/queue/
COPY packages/channels/package.json packages/channels/
RUN npm ci

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
USER node
EXPOSE 3000
CMD ["npm", "start", "-w", "@wakeelak/web", "--", "-p", "3000"]
