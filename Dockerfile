# civ5 온라인 서버 이미지 (Google Cloud Run에서 돈다, docs/deploy.md)

# 1단계: 화면(dist)을 빌드한다
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx vite build

# 2단계: 서버 실행에 필요한 것만 담는다 (이미지가 작아야 무료 저장 공간 안에 든다)
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/engine ./src/engine
COPY src/online/protocol.ts ./src/online/protocol.ts
COPY tsconfig.json tsconfig.server.json ./
# Cloud Run이 PORT(8080)를 넣어 준다. 방은 컨테이너 안 임시 폴더에 저장된다 (서버가 잠들면 사라짐)
ENV NODE_ENV=production DATA_DIR=/tmp/civ5-rooms CIV5_CLOUD=1
EXPOSE 8080
# 관리자 권한 없이 실행한다
USER node
CMD ["npx", "tsx", "server/main.ts"]
