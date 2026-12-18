# Stage 1: Build React + Vite + Tailwind + Recharts frontend
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Stage 2: Lean Python FastAPI runtime serving API + WebSocket + built React SPA
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1
ENV OPENIX_DATA_DIR=/data
ENV OPENIX_FRONTEND_DIST=/app/frontend/dist

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends iputils-ping traceroute fonts-dejavu-core && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt && rm -rf /usr/local/lib/python3.12/ensurepip /usr/local/lib/python3.12/site-packages/pip* /usr/local/lib/python3.12/site-packages/setuptools* /usr/local/bin/pip*

COPY backend/ ./backend/
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

RUN useradd -m -u 10001 -s /usr/sbin/nologin openix && mkdir -p /data && chown -R openix:openix /app /data
EXPOSE 8080
USER openix

CMD ["uvicorn", "main:app", "--app-dir", "/app/backend", "--host", "0.0.0.0", "--port", "8080"]
