#!/bin/bash

# Build script for Java execution service
# This script downloads JavaParser dependency and compiles all Java files

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB_DIR="$SCRIPT_DIR/lib"
BUILD_DIR="$SCRIPT_DIR/build"

# JavaParser version and download URL
JAVAPARSER_VERSION="3.26.3"
JAVAPARSER_JAR="javaparser-core-${JAVAPARSER_VERSION}.jar"
JAVAPARSER_URL="https://repo1.maven.org/maven2/com/github/javaparser/javaparser-core/${JAVAPARSER_VERSION}/${JAVAPARSER_JAR}"

echo "=== Java Execution Service Build Script ==="
echo ""

# Create directories
mkdir -p "$LIB_DIR"
mkdir -p "$BUILD_DIR"

# Download JavaParser if not present
if [ ! -f "$LIB_DIR/$JAVAPARSER_JAR" ]; then
    echo "Downloading JavaParser ${JAVAPARSER_VERSION}..."
    if command -v curl &> /dev/null; then
        curl -L -o "$LIB_DIR/$JAVAPARSER_JAR" "$JAVAPARSER_URL"
    elif command -v wget &> /dev/null; then
        wget -O "$LIB_DIR/$JAVAPARSER_JAR" "$JAVAPARSER_URL"
    else
        echo "Error: Neither curl nor wget is available. Please install one of them."
        exit 1
    fi
    echo "Downloaded JavaParser to $LIB_DIR/$JAVAPARSER_JAR"
else
    echo "JavaParser already downloaded: $LIB_DIR/$JAVAPARSER_JAR"
fi

# Check Java version
echo ""
echo "Checking Java version..."
if ! command -v java &> /dev/null; then
    echo "Error: Java is not installed. Please install JDK 11 or later."
    exit 1
fi

if ! command -v javac &> /dev/null; then
    echo "Error: javac is not found. Please install JDK (not just JRE)."
    exit 1
fi

java -version 2>&1 | head -1
echo ""

# Compile Java files
echo "Compiling Java files..."
CLASSPATH="$LIB_DIR/$JAVAPARSER_JAR"

# Create package directory structure
mkdir -p "$BUILD_DIR/javaservice"

# Compile all Java files
javac -encoding UTF-8 \
    -cp "$CLASSPATH" \
    -d "$BUILD_DIR" \
    -source 17 \
    -target 17 \
    "$SCRIPT_DIR/TraceEvent.java" \
    "$SCRIPT_DIR/Tracer.java" \
    "$SCRIPT_DIR/Instrumenter.java" \
    "$SCRIPT_DIR/Runner.java"

echo "Compilation successful!"
echo ""

# Create a runner script
RUNNER_SCRIPT="$SCRIPT_DIR/run.sh"
cat > "$RUNNER_SCRIPT" << EOF
#!/bin/bash
# Run the Java execution service
# Reads Java code from stdin and outputs JSON result

SCRIPT_DIR="\$(cd "\$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
LIB_DIR="\$SCRIPT_DIR/lib"
BUILD_DIR="\$SCRIPT_DIR/build"

CLASSPATH="\$BUILD_DIR:\$LIB_DIR/*"

java -cp "\$CLASSPATH" javaservice.Runner "\$@"
EOF
chmod +x "$RUNNER_SCRIPT"

echo "Created runner script: $RUNNER_SCRIPT"
echo ""

# Test the build
echo "Testing the build..."
TEST_CODE='public class Test {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}'

echo "$TEST_CODE" | "$RUNNER_SCRIPT" > /dev/null 2>&1
if [ $? -eq 0 ]; then
    echo "Build test passed!"
else
    echo "Warning: Build test did not complete successfully. Check Java installation."
fi

echo ""
echo "=== Build Complete ==="
echo ""
echo "Usage:"
echo "  echo 'Java code' | $RUNNER_SCRIPT"
echo "  or"
echo "  $RUNNER_SCRIPT path/to/file.java"
echo ""
echo "The service reads Java code and outputs a JSON object with:"
echo "  - stdout: Program output"
echo "  - stderr: Error output"
echo "  - events: Array of trace events (line, call, return)"
echo "  - terminated: Whether execution was terminated"
echo "  - reason: Termination reason (if applicable)"
