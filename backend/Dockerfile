# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts

ENV HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000

USER node
CMD ["npm", "start"]
