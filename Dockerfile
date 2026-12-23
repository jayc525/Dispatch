FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json schema.prisma ./
RUN npm ci --include=dev
COPY . .
RUN npm run build
USER node
EXPOSE 4142
CMD ["node", "server.js"]
