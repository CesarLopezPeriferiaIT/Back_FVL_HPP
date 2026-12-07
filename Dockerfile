# Imagen del servicio. La imagen base se fija por version y resumen (NFR-SEC12): CodeBuild la recibe
# en NODE_IMAGE (por ejemplo node:24-alpine@sha256:...), que se obtiene con
#   docker buildx imagetools inspect node:24-alpine
# Mientras no se defina, se usa la etiqueta de version, que NO sirve para publicar a qas ni a prd.
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS builder
WORKDIR /app
COPY package.json package-lock.json ./
# Los scripts de instalacion se deshabilitan: ningun binario nativo del proyecto los necesita y
# una de las dependencias de produccion ejecuta telemetria saliente desde su postinstall.
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src/ ./src/
RUN npm run build

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=builder --chown=node:node /app/dist/ ./dist/
# El servicio no escribe en disco: es compatible con un sistema de archivos raiz de solo lectura
# (el tiempo de ejecucion monta /tmp como tmpfs). Corre sin privilegios.
USER node
EXPOSE 3000
STOPSIGNAL SIGTERM
# Sonda de proceso. La de disponibilidad de la base es /health/ready y la usa el enrutador.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/index.js"]
