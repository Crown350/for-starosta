FROM node:22-alpine

WORKDIR /app

COPY package.json server.js cloud-server.js site-files.json ./
COPY index.html app.js dialogs.js cloud.js local-copy.js config.js api-transport.js ui-mode.js whats-new.js sw.js manifest.webmanifest schedule.json teachers-schedule.json ./
COPY icon-180.png icon-192.png icon-512.png ./
COPY scripts ./scripts
COPY data/curriculum.json ./data/curriculum.json
COPY vendor ./vendor
COPY v2 ./v2
COPY v3 ./v3
COPY club ./club

RUN mkdir -p /data && chmod 700 /data && chown -R node:node /data

USER node

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/data

EXPOSE 8787

VOLUME ["/data"]

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
