FROM node:24-alpine

WORKDIR /app
COPY package.json ./
COPY server/ ./server/
COPY phone/ ./phone/
COPY shared/ ./shared/

ENV RELAY_HOST=0.0.0.0
EXPOSE 8787

USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8787}/healthz" || exit 1
CMD ["node", "server/relay.js"]
