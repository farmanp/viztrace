# VizTrace Deployment Guide

This document provides comprehensive deployment instructions for VizTrace, covering Docker Compose, individual service deployment, production considerations, and cloud deployment options.

## Table of Contents

1. [Overview](#overview)
2. [Docker Compose Deployment](#docker-compose-deployment)
3. [Individual Service Deployment](#individual-service-deployment)
4. [Production Considerations](#production-considerations)
5. [Cloud Deployment](#cloud-deployment)
6. [Troubleshooting](#troubleshooting)

---

## Overview

VizTrace is a multi-language code visualization tool with the following services:

| Service | Port | Description | Memory Limit |
|---------|------|-------------|--------------|
| Frontend | 5173 | React + Vite (nginx in production) | - |
| Backend | 8000 | FastAPI Python backend | - |
| JS Service | 3001 | JavaScript/TypeScript execution | 256MB |
| Java Runner | 3002 | Java execution service | 512MB |
| Go Runner | 3003 | Go execution service | 256MB |
| Rust Runner | 3004 | Rust execution service | 1GB |
| C++ Runner | 3005 | C++ execution with GDB | 256MB |

### Architecture Diagram

```
                    ┌─────────────────┐
                    │    Frontend     │
                    │  (nginx:5173)   │
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │    Backend      │
                    │  (FastAPI:8000) │
                    └────────┬────────┘
                             │
         ┌───────┬───────┬───┴───┬───────┬───────┐
         │       │       │       │       │       │
    ┌────▼──┐ ┌──▼───┐ ┌─▼──┐ ┌──▼──┐ ┌──▼──┐   │
    │  JS   │ │ Java │ │ Go │ │Rust │ │ C++ │   │
    │ :3001 │ │:3002 │ │:3003│ │:3004│ │:3005│   │
    └───────┘ └──────┘ └────┘ └─────┘ └─────┘   │
```

---

## Docker Compose Deployment

Docker Compose is the recommended deployment method as it handles all service orchestration automatically.

### Prerequisites

- Docker Engine 20.10+
- Docker Compose v2.0+
- At least 4GB available RAM
- 10GB free disk space

### Quick Start

```bash
# Clone the repository
git clone <repository-url>
cd data-structure-visualizer

# Build and start all services
docker compose up --build

# Or run in detached mode
docker compose up --build -d
```

### Services and Ports

All services are defined in `docker-compose.yml`:

```yaml
services:
  js-service:      # Port 3001 - JavaScript/TypeScript execution
  java-runner:     # Port 3002 - Java execution
  go-runner:       # Port 3003 - Go execution
  rust-runner:     # Port 3004 - Rust execution
  cpp-runner:      # Port 3005 - C++ execution with GDB
  backend:         # Port 8000 - FastAPI backend
  frontend:        # Port 5173 - React frontend (nginx)
```

### Environment Variables

#### Backend Service

| Variable | Description | Default |
|----------|-------------|---------|
| `JS_SERVICE_URL` | URL to JS service | `http://js-service:3001` |
| `JAVA_SERVICE_URL` | URL to Java service | `http://java-runner:3002` |
| `GO_SERVICE_URL` | URL to Go service | `http://go-runner:3003` |
| `RUST_SERVICE_URL` | URL to Rust service | `http://rust-runner:3004` |
| `CPP_SERVICE_URL` | URL to C++ service | `http://cpp-runner:3005` |

#### Language Services

| Service | Variable | Default |
|---------|----------|---------|
| JS | `JS_SERVICE_PORT` | `3001` |
| Java | `JAVA_SERVICE_PORT` | `3002` |
| Go | `GO_SERVICE_PORT` | `3003` |
| Rust | `RUST_SERVICE_PORT` | `3004` |
| C++ | `CPP_SERVICE_PORT` | `3005` |

#### Frontend Service

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_API_URL` | Backend API URL | `http://backend:8000` |

### Resource Limits

Memory limits are configured per service:

```yaml
js-service:
  mem_limit: 256m

java-runner:
  mem_limit: 512m   # JVM requires more memory

go-runner:
  mem_limit: 256m

rust-runner:
  mem_limit: 1g     # Rust compiler is memory-intensive

cpp-runner:
  mem_limit: 256m
```

### Security Options

Language runner services include security hardening:

```yaml
security_opt:
  - no-new-privileges:true   # Prevent privilege escalation
```

The C++ service requires additional capabilities for GDB:

```yaml
cpp-runner:
  cap_add:
    - SYS_PTRACE   # Required for GDB debugging
```

### Health Checks

All services include health checks:

```yaml
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3
```

Check health status:

```bash
docker compose ps
docker inspect --format='{{.State.Health.Status}}' <container_name>
```

### Common Commands

```bash
# Start all services
docker compose up -d

# Start specific services only (e.g., just Python backend)
docker compose up backend frontend -d

# View logs
docker compose logs -f
docker compose logs backend -f

# Restart a specific service
docker compose restart backend

# Stop all services
docker compose down

# Stop and remove volumes
docker compose down -v

# Rebuild a specific service
docker compose build backend
docker compose up backend -d
```

---

## Individual Service Deployment

For development or when you only need specific language support, services can be run individually.

### Frontend (React + Vite)

**Development:**

```bash
cd data-structure-visualizer
npm install
npm run dev
```

**Production Build:**

```bash
npm run build
# Serve with any static file server
npx serve dist -p 5173
```

**Docker:**

```bash
docker build -f Dockerfile.frontend -t viztrace-frontend .
docker run -p 5173:5173 viztrace-frontend
```

### Backend (FastAPI)

**Development:**

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Production:**

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 4
```

**Docker:**

```bash
docker build -t viztrace-backend ./backend
docker run -p 8000:8000 viztrace-backend
```

### JavaScript Service

```bash
cd backend/js_service
npm install
node index.js
```

**Docker:**

```bash
docker build -t viztrace-js ./backend/js_service
docker run -p 3001:3001 viztrace-js
```

### Java Service

```bash
cd backend/java_service
./build.sh   # Downloads dependencies and compiles
java -cp ".:lib/*" Main
```

**Docker:**

```bash
docker build -t viztrace-java ./backend/java_service
docker run -p 3002:3002 viztrace-java
```

### Go Service

```bash
cd backend/go_service
go build -o go-runner .
./go-runner
```

**Docker:**

```bash
docker build -t viztrace-go ./backend/go_service
docker run -p 3003:3003 viztrace-go
```

### Rust Service

```bash
cd backend/rust_service
cargo build --release
./target/release/rust-runner
```

**Docker:**

```bash
docker build -t viztrace-rust ./backend/rust_service
docker run -p 3004:3004 viztrace-rust
```

### C++ Service

```bash
cd backend/cpp_service
pip install -r requirements.txt
python server.py
```

**Docker:**

```bash
docker build -t viztrace-cpp ./backend/cpp_service
docker run --cap-add=SYS_PTRACE -p 3005:3005 viztrace-cpp
```

### Service Dependencies

```
Frontend → Backend → [JS, Java, Go, Rust, C++]

- Frontend requires Backend to be running
- Backend can start without language services
- Language services are optional (graceful degradation)
```

---

## Production Considerations

### HTTPS/TLS Setup with Nginx

Create a production nginx configuration:

```nginx
# /etc/nginx/conf.d/viztrace.conf
upstream backend {
    server backend:8000;
}

server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    # SSL Configuration
    ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;
    ssl_session_timeout 1d;
    ssl_session_cache shared:SSL:50m;
    ssl_session_tickets off;

    # Modern SSL configuration
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256;
    ssl_prefer_server_ciphers off;

    # HSTS
    add_header Strict-Transport-Security "max-age=63072000" always;

    # Frontend static files
    root /usr/share/nginx/html;
    index index.html;

    # Gzip compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript;

    # SPA routing
    location / {
        try_files $uri $uri/ /index.html;
    }

    # API proxy
    location /api/ {
        proxy_pass http://backend/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }

    # Cache static assets
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline';" always;
}
```

### Environment Variable Configuration

Create a `.env` file for production:

```bash
# .env.production
NODE_ENV=production
VITE_API_URL=https://api.your-domain.com

# Backend
PYTHONUNBUFFERED=1
LOG_LEVEL=INFO

# Service URLs (internal Docker network)
JS_SERVICE_URL=http://js-service:3001
JAVA_SERVICE_URL=http://java-runner:3002
GO_SERVICE_URL=http://go-runner:3003
RUST_SERVICE_URL=http://rust-runner:3004
CPP_SERVICE_URL=http://cpp-runner:3005

# Security
CORS_ORIGINS=https://your-domain.com
```

Use with Docker Compose:

```bash
docker compose --env-file .env.production up -d
```

### Logging and Monitoring

#### Centralized Logging

Add logging configuration to `docker-compose.yml`:

```yaml
services:
  backend:
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
```

#### Application Logs

```bash
# View all logs
docker compose logs -f

# View specific service logs
docker compose logs -f backend

# Export logs
docker compose logs backend > backend.log
```

#### Monitoring with Prometheus (optional)

Add to `docker-compose.yml`:

```yaml
prometheus:
  image: prom/prometheus
  ports:
    - "9090:9090"
  volumes:
    - ./prometheus.yml:/etc/prometheus/prometheus.yml
```

### Scaling Considerations

#### Horizontal Scaling

For high traffic, scale stateless services:

```bash
# Scale backend to 3 instances
docker compose up -d --scale backend=3
```

Add load balancer configuration:

```yaml
# docker-compose.override.yml
services:
  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
    volumes:
      - ./nginx-lb.conf:/etc/nginx/nginx.conf
    depends_on:
      - backend
```

#### Vertical Scaling

Adjust resource limits based on usage:

```yaml
services:
  rust-runner:
    mem_limit: 2g      # Increase for complex Rust compilations
    cpus: '2.0'        # Limit CPU usage

  java-runner:
    mem_limit: 1g      # Increase for larger Java programs
```

### Security Hardening

#### Container Security

1. **Run as non-root** (already configured in Dockerfiles):

```dockerfile
RUN useradd -m -u 1001 appuser
USER appuser
```

2. **Read-only filesystem** (where possible):

```yaml
services:
  frontend:
    read_only: true
    tmpfs:
      - /tmp
```

3. **Drop capabilities**:

```yaml
services:
  backend:
    cap_drop:
      - ALL
```

#### Network Security

1. **Internal network** for backend services:

```yaml
networks:
  frontend:
    driver: bridge
  backend:
    driver: bridge
    internal: true  # No external access
```

2. **Firewall rules**: Only expose ports 80/443 to the internet.

#### Code Execution Security

The language runners already implement:

- Execution timeouts (2-30 seconds)
- Memory limits via Docker
- Restricted builtins (Python)
- Sandboxed execution environments
- Non-root user execution

---

## Cloud Deployment

### AWS

#### ECS (Elastic Container Service)

1. **Push images to ECR:**

```bash
# Authenticate
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com

# Tag and push
docker tag viztrace-backend:latest <account>.dkr.ecr.us-east-1.amazonaws.com/viztrace-backend:latest
docker push <account>.dkr.ecr.us-east-1.amazonaws.com/viztrace-backend:latest
```

2. **Create ECS Task Definition:**

```json
{
  "family": "viztrace",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "1024",
  "memory": "2048",
  "containerDefinitions": [
    {
      "name": "backend",
      "image": "<account>.dkr.ecr.us-east-1.amazonaws.com/viztrace-backend:latest",
      "portMappings": [{"containerPort": 8000}],
      "environment": [
        {"name": "JS_SERVICE_URL", "value": "http://localhost:3001"}
      ],
      "healthCheck": {
        "command": ["CMD-SHELL", "curl -f http://localhost:8000/docs || exit 1"],
        "interval": 30,
        "timeout": 10,
        "retries": 3
      }
    }
  ]
}
```

3. **Create ECS Service with ALB.**

#### EC2 with Docker Compose

```bash
# Install Docker
sudo yum update -y
sudo yum install -y docker
sudo service docker start
sudo usermod -aG docker ec2-user

# Install Docker Compose
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

# Clone and run
git clone <repository-url>
cd data-structure-visualizer
docker-compose up -d
```

### Google Cloud

#### Cloud Run

```bash
# Build and push to Container Registry
gcloud builds submit --tag gcr.io/PROJECT_ID/viztrace-backend ./backend

# Deploy
gcloud run deploy viztrace-backend \
  --image gcr.io/PROJECT_ID/viztrace-backend \
  --platform managed \
  --port 8000 \
  --memory 1Gi \
  --allow-unauthenticated
```

Note: Cloud Run has limitations for language runners due to container restrictions. Consider GKE for full functionality.

#### GKE (Google Kubernetes Engine)

1. **Create cluster:**

```bash
gcloud container clusters create viztrace-cluster \
  --num-nodes=3 \
  --machine-type=e2-medium
```

2. **Apply Kubernetes manifests:**

```yaml
# k8s/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: viztrace-backend
spec:
  replicas: 2
  selector:
    matchLabels:
      app: viztrace-backend
  template:
    metadata:
      labels:
        app: viztrace-backend
    spec:
      containers:
      - name: backend
        image: gcr.io/PROJECT_ID/viztrace-backend
        ports:
        - containerPort: 8000
        resources:
          requests:
            memory: "256Mi"
            cpu: "250m"
          limits:
            memory: "512Mi"
            cpu: "500m"
---
apiVersion: v1
kind: Service
metadata:
  name: viztrace-backend
spec:
  selector:
    app: viztrace-backend
  ports:
  - port: 8000
    targetPort: 8000
  type: LoadBalancer
```

### Heroku

Heroku requires single-container deployment. Create a `heroku.yml`:

```yaml
build:
  docker:
    web: Dockerfile.frontend
    api: backend/Dockerfile
```

Deploy:

```bash
heroku create viztrace
heroku stack:set container
git push heroku main
```

Note: Language runners require separate Heroku apps due to resource constraints.

### DigitalOcean

#### App Platform

```yaml
# .do/app.yaml
name: viztrace
services:
  - name: frontend
    source:
      type: dockerfile
      dockerfile_path: Dockerfile.frontend
    http_port: 5173
    instance_size: basic-xxs

  - name: backend
    source:
      type: dockerfile
      dockerfile_path: backend/Dockerfile
    http_port: 8000
    instance_size: basic-xs
    envs:
      - key: JS_SERVICE_URL
        value: ${js-service.PRIVATE_URL}
```

Deploy:

```bash
doctl apps create --spec .do/app.yaml
```

#### Droplet with Docker

```bash
# Create droplet with Docker pre-installed
doctl compute droplet create viztrace \
  --image docker-20-04 \
  --size s-2vcpu-4gb \
  --region nyc1

# SSH and deploy
ssh root@<droplet-ip>
git clone <repository-url>
cd data-structure-visualizer
docker-compose up -d
```

---

## Troubleshooting

### Common Issues

#### Services Not Starting

**Problem:** Container exits immediately

```bash
# Check logs
docker compose logs <service-name>

# Check container status
docker compose ps -a
```

**Solutions:**
- Verify all required files are present
- Check for syntax errors in configuration
- Ensure ports are not in use: `lsof -i :8000`

#### Backend Cannot Connect to Language Services

**Problem:** 503 Service Unavailable for language endpoints

```bash
# Verify services are running
docker compose ps

# Test internal connectivity
docker compose exec backend curl http://js-service:3001/health
```

**Solutions:**
- Ensure language services are started before backend
- Check Docker network connectivity
- Verify environment variables are set correctly

#### Out of Memory

**Problem:** Container killed (OOMKilled)

```bash
# Check container status
docker inspect <container_id> | grep OOMKilled
```

**Solutions:**
- Increase `mem_limit` in docker-compose.yml
- For Rust: increase to 2GB for complex compilations
- Monitor with `docker stats`

#### C++ Service GDB Errors

**Problem:** GDB ptrace permission denied

```bash
# Verify SYS_PTRACE capability
docker compose exec cpp-runner capsh --print
```

**Solutions:**
- Ensure `cap_add: - SYS_PTRACE` is set
- Check kernel settings: `echo 0 | sudo tee /proc/sys/kernel/yama/ptrace_scope`

### Health Check Endpoints

Each service exposes a health endpoint:

| Service | Health Endpoint |
|---------|-----------------|
| Frontend | `GET http://localhost:5173/` |
| Backend | `GET http://localhost:8000/docs` |
| JS Service | `GET http://localhost:3001/health` |
| Java Runner | `GET http://localhost:3002/health` |
| Go Runner | `GET http://localhost:3003/health` |
| Rust Runner | `GET http://localhost:3004/health` |
| C++ Runner | `GET http://localhost:3005/health` |

Check all services:

```bash
# Quick health check script
for port in 5173 8000 3001 3002 3003 3004 3005; do
  echo -n "Port $port: "
  curl -s -o /dev/null -w "%{http_code}" http://localhost:$port/health 2>/dev/null || echo "DOWN"
done
```

### Log Locations

#### Docker Logs

```bash
# View all container logs
docker compose logs

# Follow logs in real-time
docker compose logs -f

# View specific service logs
docker compose logs backend --tail=100
```

#### Application Logs

Inside containers:
- Backend: stdout (FastAPI/uvicorn logs)
- Frontend: nginx logs at `/var/log/nginx/`
- Language services: stdout

#### System Logs

```bash
# Docker daemon logs
journalctl -u docker

# Container runtime logs
docker system events
```

### Debugging Commands

```bash
# Enter a running container
docker compose exec backend /bin/bash

# Run a one-off command
docker compose run --rm backend python -c "print('test')"

# Check network connectivity
docker compose exec backend ping js-service

# View container resource usage
docker stats

# Inspect container configuration
docker inspect <container_id>

# Check Docker networks
docker network ls
docker network inspect data-structure-visualizer_default
```

### Performance Tuning

#### Backend (uvicorn)

Increase workers for production:

```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 4
```

#### Nginx

Tune worker connections:

```nginx
events {
    worker_connections 4096;
}
```

#### Docker

Prune unused resources:

```bash
docker system prune -af
docker volume prune -f
```

---

## Quick Reference

### Start Everything

```bash
docker compose up --build -d
```

### Stop Everything

```bash
docker compose down
```

### Check Status

```bash
docker compose ps
docker compose logs -f
```

### Access Application

- Frontend: http://localhost:5173
- Backend API: http://localhost:8000
- API Docs: http://localhost:8000/docs
