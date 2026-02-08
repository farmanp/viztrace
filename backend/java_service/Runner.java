package javaservice;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

/**
 * Runner - Main execution coordinator for the Java tracing service.
 *
 * This class:
 * 1. Accepts Java code via stdin or file
 * 2. Instruments the code with Tracer calls
 * 3. Compiles with javac in a temp directory
 * 4. Executes with timeout (2 seconds)
 * 5. Captures stdout/stderr
 * 6. Parses trace events from output
 * 7. Outputs JSON result matching frontend format
 */
public class Runner {

    private static final int TIMEOUT_MS = 2000;
    private static final int MAX_OUTPUT_SIZE = 100000;

    public static void main(String[] args) {
        try {
            String sourceCode;

            if (args.length > 0) {
                // Read from file
                sourceCode = Files.readString(Path.of(args[0]));
            } else {
                // Read from stdin
                BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line).append("\n");
                }
                sourceCode = sb.toString();
            }

            RunResult result = run(sourceCode);
            System.out.println(result.toJson());

        } catch (Exception e) {
            // Output error in JSON format
            RunResult errorResult = new RunResult();
            errorResult.stderr = "Runner error: " + e.getMessage();
            errorResult.terminated = true;
            errorResult.reason = "runner_error";
            System.out.println(errorResult.toJson());
        }
    }

    /**
     * Run Java code with tracing.
     */
    public static RunResult run(String sourceCode) {
        RunResult result = new RunResult();
        Path tempDir = null;

        try {
            // Create temporary directory
            tempDir = Files.createTempDirectory("java_runner_");

            // Extract class name from source
            String className = extractClassName(sourceCode);
            if (className == null) {
                result.stderr = "Could not find public class declaration";
                result.terminated = true;
                result.reason = "parse_error";
                return result;
            }

            // Instrument the source code
            String instrumentedCode;
            try {
                instrumentedCode = Instrumenter.instrument(sourceCode);
            } catch (Exception e) {
                result.stderr = "Instrumentation error: " + e.getMessage();
                result.terminated = true;
                result.reason = "instrumentation_error";
                return result;
            }

            // Write instrumented source to temp directory
            Path sourceFile = tempDir.resolve(className + ".java");
            Files.writeString(sourceFile, instrumentedCode);

            // Copy Tracer and TraceEvent classes to temp directory
            copyTracerClasses(tempDir);

            // Compile
            CompileResult compileResult = compile(tempDir, className);
            if (!compileResult.success) {
                result.stderr = "Compilation error:\n" + compileResult.output;
                result.terminated = true;
                result.reason = "compilation_error";
                return result;
            }

            // Execute
            ExecuteResult execResult = execute(tempDir, className);
            result.stdout = execResult.stdout;
            result.stderr = execResult.stderr;
            result.terminated = execResult.terminated;
            result.reason = execResult.reason;

            // Parse trace events from stdout
            parseTraceEvents(result);

        } catch (Exception e) {
            result.stderr = "Execution error: " + e.getMessage();
            result.terminated = true;
            result.reason = "execution_error";
        } finally {
            // Cleanup temp directory
            if (tempDir != null) {
                try {
                    deleteDirectory(tempDir);
                } catch (IOException e) {
                    // Ignore cleanup errors
                }
            }
        }

        return result;
    }

    /**
     * Extract the main public class name from source code.
     */
    private static String extractClassName(String source) {
        Pattern pattern = Pattern.compile("public\\s+class\\s+(\\w+)");
        Matcher matcher = pattern.matcher(source);
        if (matcher.find()) {
            return matcher.group(1);
        }
        return null;
    }

    /**
     * Copy Tracer and TraceEvent classes to the temp directory.
     * These need to be compiled alongside user code.
     */
    private static void copyTracerClasses(Path tempDir) throws IOException {
        // Create javaservice package directory
        Path packageDir = tempDir.resolve("javaservice");
        Files.createDirectories(packageDir);

        // Get the path to our compiled classes or source files
        // First, try to find the source files relative to our location
        String classPath = System.getProperty("java.class.path");
        Path serviceDir = null;

        for (String path : classPath.split(File.pathSeparator)) {
            Path p = Path.of(path);
            if (Files.isDirectory(p)) {
                Path tracerSource = p.resolve("javaservice").resolve("Tracer.java");
                if (Files.exists(tracerSource)) {
                    serviceDir = p.resolve("javaservice");
                    break;
                }
                // Also check parent for source files
                Path parentTracer = p.getParent();
                if (parentTracer != null) {
                    tracerSource = parentTracer.resolve("Tracer.java");
                    if (Files.exists(tracerSource)) {
                        serviceDir = parentTracer;
                        break;
                    }
                }
            }
        }

        // If we can't find source files, embed the Tracer source directly
        String tracerSource = getTracerSourceCode();
        String traceEventSource = getTraceEventSourceCode();

        Files.writeString(packageDir.resolve("Tracer.java"), tracerSource);
        Files.writeString(packageDir.resolve("TraceEvent.java"), traceEventSource);
    }

    /**
     * Get embedded Tracer source code.
     */
    private static String getTracerSourceCode() {
        return """
            package javaservice;

            import java.util.*;

            public class Tracer {
                private static final List<TraceEvent> events = new ArrayList<>();
                private static final int MAX_EVENTS = 10000;

                public static void line(int lineNumber, String localsJson) {
                    if (events.size() >= MAX_EVENTS) return;
                    TraceEvent event = new TraceEvent("line", lineNumber);
                    event.setLocals(parseLocalsJson(localsJson));
                    events.add(event);
                }

                public static void call(String methodName, int lineNumber, String localsJson) {
                    if (events.size() >= MAX_EVENTS) return;
                    TraceEvent event = new TraceEvent("call", lineNumber, methodName);
                    event.setLocals(parseLocalsJson(localsJson));
                    events.add(event);
                }

                public static void returnValue(String methodName, int lineNumber, String value) {
                    if (events.size() >= MAX_EVENTS) return;
                    TraceEvent event = new TraceEvent("return", lineNumber, methodName);
                    event.setReturnValue(value);
                    events.add(event);
                }

                public static void outputEvents() {
                    StringBuilder sb = new StringBuilder();
                    sb.append("__TRACE_START__[");
                    for (int i = 0; i < events.size(); i++) {
                        if (i > 0) sb.append(",");
                        sb.append(events.get(i).toJson());
                    }
                    sb.append("]__TRACE_END__");
                    System.out.println(sb.toString());
                }

                public static void reset() { events.clear(); }
                public static int getEventCount() { return events.size(); }

                private static Map<String, Object> parseLocalsJson(String json) {
                    Map<String, Object> result = new LinkedHashMap<>();
                    if (json == null || json.isEmpty() || json.equals("{}")) return result;
                    json = json.trim();
                    if (json.startsWith("{")) json = json.substring(1);
                    if (json.endsWith("}")) json = json.substring(0, json.length() - 1);
                    json = json.trim();
                    if (json.isEmpty()) return result;

                    int i = 0;
                    while (i < json.length()) {
                        while (i < json.length() && Character.isWhitespace(json.charAt(i))) i++;
                        if (i >= json.length()) break;
                        if (json.charAt(i) != '"') break;
                        i++;
                        int keyStart = i;
                        while (i < json.length() && json.charAt(i) != '"') {
                            if (json.charAt(i) == '\\\\') i++;
                            i++;
                        }
                        String key = json.substring(keyStart, i);
                        i++;
                        while (i < json.length() && (json.charAt(i) == ':' || Character.isWhitespace(json.charAt(i)))) i++;

                        Object value = null;
                        if (i < json.length()) {
                            char c = json.charAt(i);
                            if (c == '"') {
                                i++;
                                StringBuilder sb = new StringBuilder();
                                while (i < json.length() && json.charAt(i) != '"') {
                                    if (json.charAt(i) == '\\\\' && i + 1 < json.length()) {
                                        i++;
                                        char escaped = json.charAt(i);
                                        switch (escaped) {
                                            case 'n': sb.append('\\n'); break;
                                            case 't': sb.append('\\t'); break;
                                            case 'r': sb.append('\\r'); break;
                                            case '"': sb.append('"'); break;
                                            case '\\\\': sb.append('\\\\'); break;
                                            default: sb.append(escaped);
                                        }
                                    } else {
                                        sb.append(json.charAt(i));
                                    }
                                    i++;
                                }
                                value = sb.toString();
                                i++;
                            } else if (c == '[') {
                                int depth = 1; int start = i; i++;
                                while (i < json.length() && depth > 0) {
                                    if (json.charAt(i) == '[') depth++;
                                    else if (json.charAt(i) == ']') depth--;
                                    else if (json.charAt(i) == '"') { i++; while (i < json.length() && json.charAt(i) != '"') { if (json.charAt(i) == '\\\\') i++; i++; } }
                                    i++;
                                }
                                value = json.substring(start, i);
                            } else if (c == '{') {
                                int depth = 1; int start = i; i++;
                                while (i < json.length() && depth > 0) {
                                    if (json.charAt(i) == '{') depth++;
                                    else if (json.charAt(i) == '}') depth--;
                                    else if (json.charAt(i) == '"') { i++; while (i < json.length() && json.charAt(i) != '"') { if (json.charAt(i) == '\\\\') i++; i++; } }
                                    i++;
                                }
                                value = json.substring(start, i);
                            } else if (Character.isDigit(c) || c == '-' || c == '.') {
                                int start = i;
                                while (i < json.length() && (Character.isDigit(json.charAt(i)) || json.charAt(i) == '.' || json.charAt(i) == '-' || json.charAt(i) == 'e' || json.charAt(i) == 'E')) i++;
                                String numStr = json.substring(start, i);
                                if (numStr.contains(".") || numStr.contains("e") || numStr.contains("E")) value = Double.parseDouble(numStr);
                                else { try { value = Integer.parseInt(numStr); } catch (NumberFormatException e) { value = Long.parseLong(numStr); } }
                            } else if (json.regionMatches(i, "true", 0, 4)) { value = true; i += 4; }
                            else if (json.regionMatches(i, "false", 0, 5)) { value = false; i += 5; }
                            else if (json.regionMatches(i, "null", 0, 4)) { value = null; i += 4; }
                        }
                        result.put(key, value);
                        while (i < json.length() && (json.charAt(i) == ',' || Character.isWhitespace(json.charAt(i)))) i++;
                    }
                    return result;
                }

                public static String buildLocals(Object... pairs) {
                    if (pairs.length == 0 || pairs.length % 2 != 0) return "{}";
                    StringBuilder sb = new StringBuilder("{");
                    for (int i = 0; i < pairs.length; i += 2) {
                        if (i > 0) sb.append(",");
                        String name = String.valueOf(pairs[i]);
                        Object value = pairs[i + 1];
                        sb.append("\\"").append(escapeJson(name)).append("\\":");
                        sb.append(toJsonValue(value));
                    }
                    return sb.append("}").toString();
                }

                public static String toJsonValue(Object value) {
                    if (value == null) return "null";
                    else if (value instanceof String) return "\\"" + escapeJson((String) value) + "\\"";
                    else if (value instanceof Character) return "\\"" + escapeJson(value.toString()) + "\\"";
                    else if (value instanceof Number) return value.toString();
                    else if (value instanceof Boolean) return value.toString();
                    else if (value instanceof int[]) { int[] arr = (int[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append(arr[j]); } return sb.append("]").toString(); }
                    else if (value instanceof double[]) { double[] arr = (double[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append(arr[j]); } return sb.append("]").toString(); }
                    else if (value instanceof long[]) { long[] arr = (long[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append(arr[j]); } return sb.append("]").toString(); }
                    else if (value instanceof boolean[]) { boolean[] arr = (boolean[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append(arr[j]); } return sb.append("]").toString(); }
                    else if (value instanceof char[]) { char[] arr = (char[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append("\\"").append(escapeJson(String.valueOf(arr[j]))).append("\\""); } return sb.append("]").toString(); }
                    else if (value instanceof Object[]) { Object[] arr = (Object[]) value; StringBuilder sb = new StringBuilder("["); for (int j = 0; j < arr.length; j++) { if (j > 0) sb.append(","); sb.append(toJsonValue(arr[j])); } return sb.append("]").toString(); }
                    else if (value instanceof java.util.List) { java.util.List<?> list = (java.util.List<?>) value; StringBuilder sb = new StringBuilder("["); boolean first = true; for (Object item : list) { if (!first) sb.append(","); first = false; sb.append(toJsonValue(item)); } return sb.append("]").toString(); }
                    else if (value instanceof java.util.Map) { java.util.Map<?, ?> map = (java.util.Map<?, ?>) value; StringBuilder sb = new StringBuilder("{"); boolean first = true; for (java.util.Map.Entry<?, ?> entry : map.entrySet()) { if (!first) sb.append(","); first = false; sb.append("\\"").append(escapeJson(String.valueOf(entry.getKey()))).append("\\":").append(toJsonValue(entry.getValue())); } return sb.append("}").toString(); }
                    else if (value instanceof java.util.Set) { java.util.Set<?> set = (java.util.Set<?>) value; StringBuilder sb = new StringBuilder("["); boolean first = true; for (Object item : set) { if (!first) sb.append(","); first = false; sb.append(toJsonValue(item)); } return sb.append("]").toString(); }
                    else return "\\"" + escapeJson(value.toString()) + "\\"";
                }

                private static String escapeJson(String s) {
                    if (s == null) return "";
                    StringBuilder sb = new StringBuilder();
                    for (int i = 0; i < s.length(); i++) {
                        char c = s.charAt(i);
                        switch (c) {
                            case '\\\\': sb.append("\\\\\\\\"); break;
                            case '"': sb.append("\\\\\\""); break;
                            case '\\n': sb.append("\\\\n"); break;
                            case '\\r': sb.append("\\\\r"); break;
                            case '\\t': sb.append("\\\\t"); break;
                            default: if (c < 32) sb.append(String.format("\\\\u%04x", (int) c)); else sb.append(c);
                        }
                    }
                    return sb.toString();
                }
            }
            """;
    }

    /**
     * Get embedded TraceEvent source code.
     */
    private static String getTraceEventSourceCode() {
        return """
            package javaservice;

            import java.util.Map;

            public class TraceEvent {
                private String type;
                private int line;
                private String function;
                private Map<String, Object> locals;
                private String returnValue;

                public TraceEvent() {}
                public TraceEvent(String type, int line) { this.type = type; this.line = line; }
                public TraceEvent(String type, int line, String function) { this.type = type; this.line = line; this.function = function; }

                public String getType() { return type; }
                public void setType(String type) { this.type = type; }
                public int getLine() { return line; }
                public void setLine(int line) { this.line = line; }
                public String getFunction() { return function; }
                public void setFunction(String function) { this.function = function; }
                public Map<String, Object> getLocals() { return locals; }
                public void setLocals(Map<String, Object> locals) { this.locals = locals; }
                public String getReturnValue() { return returnValue; }
                public void setReturnValue(String returnValue) { this.returnValue = returnValue; }

                public String toJson() {
                    StringBuilder sb = new StringBuilder();
                    sb.append("{");
                    sb.append("\\"type\\":\\"").append(escapeJson(type)).append("\\"");
                    sb.append(",\\"line\\":").append(line);
                    if (function != null) sb.append(",\\"function\\":\\"").append(escapeJson(function)).append("\\"");
                    if (locals != null && !locals.isEmpty()) sb.append(",\\"locals\\":").append(mapToJson(locals));
                    if (returnValue != null) sb.append(",\\"return_value\\":\\"").append(escapeJson(returnValue)).append("\\"");
                    sb.append("}");
                    return sb.toString();
                }

                private static String escapeJson(String s) {
                    if (s == null) return "";
                    return s.replace("\\\\", "\\\\\\\\").replace("\\"", "\\\\\\"").replace("\\n", "\\\\n").replace("\\r", "\\\\r").replace("\\t", "\\\\t");
                }

                private static String mapToJson(Map<String, Object> map) {
                    StringBuilder sb = new StringBuilder("{");
                    boolean first = true;
                    for (Map.Entry<String, Object> entry : map.entrySet()) {
                        if (!first) sb.append(",");
                        first = false;
                        sb.append("\\"").append(escapeJson(entry.getKey())).append("\\":");
                        sb.append(valueToJson(entry.getValue()));
                    }
                    return sb.append("}").toString();
                }

                private static String valueToJson(Object value) {
                    if (value == null) return "null";
                    else if (value instanceof String) return "\\"" + escapeJson((String) value) + "\\"";
                    else if (value instanceof Number || value instanceof Boolean) return value.toString();
                    else return "\\"" + escapeJson(value.toString()) + "\\"";
                }
            }
            """;
    }

    /**
     * Compile Java code.
     */
    private static CompileResult compile(Path tempDir, String className) throws Exception {
        CompileResult result = new CompileResult();

        // Build javac command
        List<String> command = new ArrayList<>();
        command.add("javac");
        command.add("-encoding");
        command.add("UTF-8");
        command.add("-d");
        command.add(tempDir.toString());

        // Add all Java files
        command.add(tempDir.resolve("javaservice").resolve("TraceEvent.java").toString());
        command.add(tempDir.resolve("javaservice").resolve("Tracer.java").toString());
        command.add(tempDir.resolve(className + ".java").toString());

        ProcessBuilder pb = new ProcessBuilder(command);
        pb.directory(tempDir.toFile());
        pb.redirectErrorStream(true);

        Process process = pb.start();
        StringBuilder output = new StringBuilder();

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                output.append(line).append("\n");
            }
        }

        int exitCode = process.waitFor();
        result.success = (exitCode == 0);
        result.output = output.toString();

        return result;
    }

    /**
     * Execute compiled Java code.
     */
    private static ExecuteResult execute(Path tempDir, String className) throws Exception {
        ExecuteResult result = new ExecuteResult();

        // Build java command with security restrictions
        List<String> command = new ArrayList<>();
        command.add("java");
        command.add("-Xmx128m");  // Limit memory
        command.add("-cp");
        command.add(tempDir.toString());

        // Security manager to prevent file/network access (Note: deprecated in newer Java)
        // For now, we rely on timeout and memory limits

        command.add(className);

        ProcessBuilder pb = new ProcessBuilder(command);
        pb.directory(tempDir.toFile());

        // Separate stdout and stderr
        Process process = pb.start();

        ExecutorService executor = Executors.newFixedThreadPool(2);
        StringBuilder stdout = new StringBuilder();
        StringBuilder stderr = new StringBuilder();

        Future<?> stdoutFuture = executor.submit(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                String line;
                while ((line = reader.readLine()) != null && stdout.length() < MAX_OUTPUT_SIZE) {
                    stdout.append(line).append("\n");
                }
            } catch (IOException e) {
                // Ignore
            }
        });

        Future<?> stderrFuture = executor.submit(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getErrorStream()))) {
                String line;
                while ((line = reader.readLine()) != null && stderr.length() < MAX_OUTPUT_SIZE) {
                    stderr.append(line).append("\n");
                }
            } catch (IOException e) {
                // Ignore
            }
        });

        boolean finished = process.waitFor(TIMEOUT_MS, TimeUnit.MILLISECONDS);

        if (!finished) {
            process.destroyForcibly();
            result.terminated = true;
            result.reason = "timeout";
        } else {
            int exitCode = process.exitValue();
            if (exitCode != 0) {
                result.terminated = true;
                result.reason = "runtime_error";
            }
        }

        // Wait for output readers to finish
        try {
            stdoutFuture.get(500, TimeUnit.MILLISECONDS);
            stderrFuture.get(500, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            // Ignore timeout on readers
        }

        executor.shutdownNow();

        result.stdout = stdout.toString();
        result.stderr = stderr.toString();

        return result;
    }

    /**
     * Parse trace events from stdout.
     */
    private static void parseTraceEvents(RunResult result) {
        String stdout = result.stdout;

        // Look for __TRACE_START__...__TRACE_END__ marker
        int startIdx = stdout.indexOf("__TRACE_START__");
        int endIdx = stdout.indexOf("__TRACE_END__");

        if (startIdx >= 0 && endIdx > startIdx) {
            String traceJson = stdout.substring(startIdx + "__TRACE_START__".length(), endIdx);
            result.eventsJson = traceJson;

            // Remove trace from stdout (keep only user output)
            String beforeTrace = stdout.substring(0, startIdx);
            String afterTrace = endIdx + "__TRACE_END__".length() < stdout.length() ?
                stdout.substring(endIdx + "__TRACE_END__".length()) : "";
            result.stdout = (beforeTrace + afterTrace).trim();
        }
    }

    /**
     * Delete directory recursively.
     */
    private static void deleteDirectory(Path dir) throws IOException {
        if (!Files.exists(dir)) return;

        Files.walk(dir)
            .sorted(Comparator.reverseOrder())
            .forEach(path -> {
                try {
                    Files.delete(path);
                } catch (IOException e) {
                    // Ignore
                }
            });
    }

    /**
     * Compile result.
     */
    private static class CompileResult {
        boolean success;
        String output;
    }

    /**
     * Execute result.
     */
    private static class ExecuteResult {
        String stdout = "";
        String stderr = "";
        boolean terminated;
        String reason;
    }

    /**
     * Run result matching frontend format.
     */
    public static class RunResult {
        public String stdout = "";
        public String stderr = "";
        public String eventsJson = "[]";
        public boolean terminated;
        public String reason;

        public String toJson() {
            StringBuilder sb = new StringBuilder();
            sb.append("{");
            sb.append("\"stdout\":\"").append(escapeJson(stdout)).append("\"");
            sb.append(",\"stderr\":\"").append(escapeJson(stderr)).append("\"");
            sb.append(",\"events\":").append(eventsJson);
            sb.append(",\"terminated\":").append(terminated);
            if (reason != null) {
                sb.append(",\"reason\":\"").append(escapeJson(reason)).append("\"");
            } else {
                sb.append(",\"reason\":null");
            }
            sb.append("}");
            return sb.toString();
        }

        private static String escapeJson(String s) {
            if (s == null) return "";
            return s.replace("\\", "\\\\")
                    .replace("\"", "\\\"")
                    .replace("\n", "\\n")
                    .replace("\r", "\\r")
                    .replace("\t", "\\t");
        }
    }
}
