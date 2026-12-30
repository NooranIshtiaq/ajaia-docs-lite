# Portable image for any container host (Railway, Fly.io, a VM...).
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4000 DATABASE_PATH=/app/data/app.db
COPY --from=build /app /app
EXPOSE 4000
CMD ["node", "server/index.js"]
