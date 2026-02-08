# Java Execution Service
FROM eclipse-temurin:21-jdk-alpine

WORKDIR /app

# Install required tools
RUN apk add --no-cache bash curl

# Download JavaParser dependency
RUN mkdir -p /app/lib && \
    curl -L -o /app/lib/javaparser-core.jar \
    "https://repo1.maven.org/maven2/com/github/javaparser/javaparser-core/3.25.8/javaparser-core-3.25.8.jar" && \
    curl -L -o /app/lib/json.jar \
    "https://repo1.maven.org/maven2/org/json/json/20231013/json-20231013.jar"

# Copy source files
COPY *.java ./
COPY build.sh ./

# Build the service
RUN chmod +x build.sh && ./build.sh

# Create non-root user for security
RUN addgroup -g 1001 -S appgroup && \
    adduser -S appuser -u 1001 -G appgroup && \
    mkdir -p /tmp/java-runner && \
    chown -R appuser:appgroup /tmp/java-runner

USER appuser

# Expose port
EXPOSE 3002

# Set environment
ENV JAVA_SERVICE_PORT=3002
ENV CLASSPATH=/app:/app/lib/*

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:3002/health || exit 1

# Start server
CMD ["java", "Main"]
