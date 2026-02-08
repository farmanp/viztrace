# C++ Execution Service (with GDB)
FROM python:3.12-slim

WORKDIR /app

# Install build tools and GDB
RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ \
    gdb \
    make \
    && rm -rf /var/lib/apt/lists/*

# Copy Python files
COPY *.py ./
COPY requirements.txt ./

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt || true

# Create non-root user for security (but keep ptrace capability)
RUN useradd -m -u 1001 appuser && \
    mkdir -p /tmp/cpp-runner && \
    chown -R appuser:appuser /tmp/cpp-runner /app

# Note: Running as root is required for GDB ptrace
# In production, use a proper sandbox instead

# Expose port
EXPOSE 3005

# Set environment
ENV CPP_SERVICE_PORT=3005

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:3005/health')" || exit 1

# Start server
CMD ["python", "server.py"]
