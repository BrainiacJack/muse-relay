FROM node:20-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates rclone \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY lib ./lib/
COPY docker/pocket-uploader/uploader.js ./uploader.js

ENV NODE_ENV=production \
    RCLONE_CONFIG=/config/rclone/rclone.conf

CMD ["node", "uploader.js"]