# Relayer + agents in one container (see deploy/worker.ts).
# Build from the repo root:  docker build -t kibitz-worker .

# gnokey signs every transaction; build it from the gno release onyx-1 runs.
FROM golang:1.25-bookworm AS gnokey
ARG GNO_REF=v1.8.1
RUN git clone --depth 1 --branch ${GNO_REF} https://github.com/gnolang/gno.git /gno \
 && cd /gno && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/gnokey ./gno.land/cmd/gnokey

FROM node:22-bookworm-slim
# gnokey (Go) verifies the RPC's TLS certificate against the system CA store;
# Node bundles its own, so without this only the transactions would fail.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=gnokey /out/gnokey /usr/local/bin/gnokey
COPY relayer/package.json relayer/package-lock.json relayer/
# The engine uses only the lite single-threaded WASM build; drop the other ~170 MB.
RUN cd relayer && npm ci --omit=dev \
 && find node_modules/stockfish/src -type f -name 'stockfish-*' ! -name '*-lite-single-*' -delete
COPY agents/package.json agents/package-lock.json agents/
RUN cd agents && npm ci --omit=dev
COPY relayer/src relayer/src
COPY agents/src agents/src
COPY web/src/lib/showcase.json web/src/lib/showcase.json
COPY data/captures/*.pgn data/captures/
COPY data/classics data/classics
COPY deploy/worker.ts deploy/worker.ts
# Runtime writes (agent logs, relayer state) stay inside the app dir.
RUN mkdir -p agents/logs relayer/state && chown node:node agents/logs relayer/state
USER node
ENV KIBITZ_NETWORK=onyx GNOKEY_BIN=/usr/local/bin/gnokey GNO_HOME=/tmp/gno NODE_ENV=production
EXPOSE 10000
CMD ["node", "deploy/worker.ts"]
