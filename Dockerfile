# Single-image deploy: build the client, serve it + the game WebSocket from Node.
FROM node:22-slim

WORKDIR /app

# install deps first for better layer caching
COPY package.json package-lock.json ./
COPY engine/package.json engine/
COPY shared/package.json shared/
COPY corpus/package.json corpus/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci

# build the client bundle
COPY . .
RUN npm run build:client

ENV NODE_ENV=production
ENV PORT=8080
ENV CLIENT_DIR=/app/client/dist
EXPOSE 8080

# tsx runs the TypeScript server (and resolves the workspace packages) directly
CMD ["node", "--import", "tsx", "server/src/index.ts"]
