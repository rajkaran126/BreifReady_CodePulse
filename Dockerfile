# Runs BriefReady on any host that supports containers. No packages to install.
FROM node:24-slim
WORKDIR /app
COPY package.json server.mjs index.html client.html icon.svg ./
COPY server ./server
COPY js ./js
COPY css ./css
ENV HOST=0.0.0.0 PORT=8080 STORAGE_DIR=/storage TRUST_PROXY=1
RUN mkdir -p /storage && chown node:node /storage
USER node
VOLUME /storage
EXPOSE 8080
CMD ["node", "server.mjs"]
