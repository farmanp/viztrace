# Rust Execution Service
FROM rust:1.75-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache musl-dev

# Copy Cargo files first for caching
COPY Cargo.toml ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && \
    cargo build --release && \
    rm -rf src

# Copy source files
COPY src/ ./src/

# Build the service
RUN cargo build --release

# Production image
FROM rust:1.75-alpine

WORKDIR /app

# Install runtime dependencies
RUN apk add --no-cache musl-dev

# Copy the built binary
COPY --from=builder /app/target/release/rust-runner /app/

# Create non-root user for security
RUN addgroup -g 1001 -S appgroup && \
    adduser -S appuser -u 1001 -G appgroup && \
    mkdir -p /tmp/rust-runner && \
    chown -R appuser:appgroup /tmp/rust-runner /app

USER appuser

# Expose port
EXPOSE 3004

# Set environment
ENV RUST_SERVICE_PORT=3004
ENV CARGO_HOME=/tmp/rust-runner/cargo
ENV RUSTUP_HOME=/tmp/rust-runner/rustup

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3004/health || exit 1

# Start server
CMD ["/app/rust-runner"]
