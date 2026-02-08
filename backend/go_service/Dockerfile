# Go Execution Service
FROM golang:1.22-alpine AS builder

WORKDIR /app

# Copy go.mod first for caching
COPY go.mod ./
RUN go mod download || true

# Copy source files
COPY *.go ./

# Build the service
RUN CGO_ENABLED=0 GOOS=linux go build -o /app/go-runner .

# Production image
FROM golang:1.22-alpine

WORKDIR /app

# Copy the built binary
COPY --from=builder /app/go-runner /app/

# Create non-root user for security
RUN addgroup -g 1001 -S appgroup && \
    adduser -S appuser -u 1001 -G appgroup && \
    mkdir -p /tmp/go-runner && \
    chown -R appuser:appgroup /tmp/go-runner /app

USER appuser

# Expose port
EXPOSE 3003

# Set environment
ENV GO_SERVICE_PORT=3003
ENV GOCACHE=/tmp/go-runner/cache
ENV GOPATH=/tmp/go-runner/gopath

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3003/health || exit 1

# Start server
CMD ["/app/go-runner"]
