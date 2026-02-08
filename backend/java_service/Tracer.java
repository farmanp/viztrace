package javaservice;

import java.util.*;

/**
 * Tracer - A helper class that gets injected into user code to collect trace events.
 * This class provides static methods that are called by the instrumented code.
 *
 * The instrumented code will call these methods at:
 * - Each line execution
 * - Method entry (call)
 * - Method return
 *
 * At the end of execution, the collected events are output as JSON.
 */
public class Tracer {
    private static final List<TraceEvent> events = new ArrayList<>();
    private static final int MAX_EVENTS = 10000;  // Prevent runaway loops

    /**
     * Record a line execution event.
     * @param lineNumber The source line number being executed
     * @param localsJson JSON string of local variables at this point
     */
    public static void line(int lineNumber, String localsJson) {
        if (events.size() >= MAX_EVENTS) return;

        TraceEvent event = new TraceEvent("line", lineNumber);
        event.setLocals(parseLocalsJson(localsJson));
        events.add(event);
    }

    /**
     * Record a method call event.
     * @param methodName The name of the method being called
     * @param lineNumber The source line number where the method starts
     * @param localsJson JSON string of local variables (parameters) at method entry
     */
    public static void call(String methodName, int lineNumber, String localsJson) {
        if (events.size() >= MAX_EVENTS) return;

        TraceEvent event = new TraceEvent("call", lineNumber, methodName);
        event.setLocals(parseLocalsJson(localsJson));
        events.add(event);
    }

    /**
     * Record a return event with value.
     * @param methodName The name of the method returning
     * @param lineNumber The source line number of the return statement
     * @param value String representation of the return value
     */
    public static void returnValue(String methodName, int lineNumber, String value) {
        if (events.size() >= MAX_EVENTS) return;

        TraceEvent event = new TraceEvent("return", lineNumber, methodName);
        event.setReturnValue(value);
        events.add(event);
    }

    /**
     * Output all collected events as JSON array.
     * Called at the end of program execution.
     */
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

    /**
     * Reset the tracer (useful for testing).
     */
    public static void reset() {
        events.clear();
    }

    /**
     * Get the number of recorded events.
     */
    public static int getEventCount() {
        return events.size();
    }

    /**
     * Parse a simple locals JSON string into a Map.
     * Format: {"varName": value, ...}
     * This is a simple parser for the JSON we generate ourselves.
     */
    private static Map<String, Object> parseLocalsJson(String json) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (json == null || json.isEmpty() || json.equals("{}")) {
            return result;
        }

        // Remove outer braces
        json = json.trim();
        if (json.startsWith("{")) json = json.substring(1);
        if (json.endsWith("}")) json = json.substring(0, json.length() - 1);
        json = json.trim();

        if (json.isEmpty()) {
            return result;
        }

        // Parse key-value pairs (simple parsing, handles basic types)
        int i = 0;
        while (i < json.length()) {
            // Skip whitespace
            while (i < json.length() && Character.isWhitespace(json.charAt(i))) i++;
            if (i >= json.length()) break;

            // Parse key (expect "key":)
            if (json.charAt(i) != '"') break;
            i++; // Skip opening quote
            int keyStart = i;
            while (i < json.length() && json.charAt(i) != '"') {
                if (json.charAt(i) == '\\') i++; // Skip escaped chars
                i++;
            }
            String key = json.substring(keyStart, i);
            i++; // Skip closing quote

            // Skip : and whitespace
            while (i < json.length() && (json.charAt(i) == ':' || Character.isWhitespace(json.charAt(i)))) i++;

            // Parse value
            Object value = null;
            if (i < json.length()) {
                char c = json.charAt(i);
                if (c == '"') {
                    // String value
                    i++; // Skip opening quote
                    StringBuilder sb = new StringBuilder();
                    while (i < json.length() && json.charAt(i) != '"') {
                        if (json.charAt(i) == '\\' && i + 1 < json.length()) {
                            i++;
                            char escaped = json.charAt(i);
                            switch (escaped) {
                                case 'n': sb.append('\n'); break;
                                case 't': sb.append('\t'); break;
                                case 'r': sb.append('\r'); break;
                                case '"': sb.append('"'); break;
                                case '\\': sb.append('\\'); break;
                                default: sb.append(escaped);
                            }
                        } else {
                            sb.append(json.charAt(i));
                        }
                        i++;
                    }
                    value = sb.toString();
                    i++; // Skip closing quote
                } else if (c == '[') {
                    // Array value - find matching ]
                    int depth = 1;
                    int start = i;
                    i++;
                    while (i < json.length() && depth > 0) {
                        if (json.charAt(i) == '[') depth++;
                        else if (json.charAt(i) == ']') depth--;
                        else if (json.charAt(i) == '"') {
                            i++;
                            while (i < json.length() && json.charAt(i) != '"') {
                                if (json.charAt(i) == '\\') i++;
                                i++;
                            }
                        }
                        i++;
                    }
                    value = json.substring(start, i); // Keep as string for now
                } else if (c == '{') {
                    // Nested object - find matching }
                    int depth = 1;
                    int start = i;
                    i++;
                    while (i < json.length() && depth > 0) {
                        if (json.charAt(i) == '{') depth++;
                        else if (json.charAt(i) == '}') depth--;
                        else if (json.charAt(i) == '"') {
                            i++;
                            while (i < json.length() && json.charAt(i) != '"') {
                                if (json.charAt(i) == '\\') i++;
                                i++;
                            }
                        }
                        i++;
                    }
                    value = json.substring(start, i); // Keep as string for now
                } else if (Character.isDigit(c) || c == '-' || c == '.') {
                    // Number value
                    int start = i;
                    while (i < json.length() && (Character.isDigit(json.charAt(i)) ||
                           json.charAt(i) == '.' || json.charAt(i) == '-' ||
                           json.charAt(i) == 'e' || json.charAt(i) == 'E')) {
                        i++;
                    }
                    String numStr = json.substring(start, i);
                    if (numStr.contains(".") || numStr.contains("e") || numStr.contains("E")) {
                        value = Double.parseDouble(numStr);
                    } else {
                        try {
                            value = Integer.parseInt(numStr);
                        } catch (NumberFormatException e) {
                            value = Long.parseLong(numStr);
                        }
                    }
                } else if (json.regionMatches(i, "true", 0, 4)) {
                    value = true;
                    i += 4;
                } else if (json.regionMatches(i, "false", 0, 5)) {
                    value = false;
                    i += 5;
                } else if (json.regionMatches(i, "null", 0, 4)) {
                    value = null;
                    i += 4;
                }
            }

            result.put(key, value);

            // Skip comma and whitespace
            while (i < json.length() && (json.charAt(i) == ',' || Character.isWhitespace(json.charAt(i)))) i++;
        }

        return result;
    }

    // ============================================================================
    // Helper methods for building locals JSON from Java variables
    // ============================================================================

    /**
     * Create a JSON string for local variables.
     * Usage: Tracer.buildLocals("x", x, "y", y, ...)
     */
    public static String buildLocals(Object... pairs) {
        if (pairs.length == 0 || pairs.length % 2 != 0) {
            return "{}";
        }

        StringBuilder sb = new StringBuilder("{");
        for (int i = 0; i < pairs.length; i += 2) {
            if (i > 0) sb.append(",");
            String name = String.valueOf(pairs[i]);
            Object value = pairs[i + 1];
            sb.append("\"").append(escapeJson(name)).append("\":");
            sb.append(toJsonValue(value));
        }
        sb.append("}");
        return sb.toString();
    }

    /**
     * Convert a Java value to JSON string.
     */
    public static String toJsonValue(Object value) {
        if (value == null) {
            return "null";
        } else if (value instanceof String) {
            return "\"" + escapeJson((String) value) + "\"";
        } else if (value instanceof Character) {
            return "\"" + escapeJson(value.toString()) + "\"";
        } else if (value instanceof Number) {
            return value.toString();
        } else if (value instanceof Boolean) {
            return value.toString();
        } else if (value instanceof int[]) {
            return intArrayToJson((int[]) value);
        } else if (value instanceof double[]) {
            return doubleArrayToJson((double[]) value);
        } else if (value instanceof long[]) {
            return longArrayToJson((long[]) value);
        } else if (value instanceof boolean[]) {
            return boolArrayToJson((boolean[]) value);
        } else if (value instanceof char[]) {
            return charArrayToJson((char[]) value);
        } else if (value instanceof Object[]) {
            return objectArrayToJson((Object[]) value);
        } else if (value instanceof List) {
            return listToJson((List<?>) value);
        } else if (value instanceof Map) {
            return mapToJson((Map<?, ?>) value);
        } else if (value instanceof Set) {
            return setToJson((Set<?>) value);
        } else {
            // For other objects, use toString representation
            return "\"" + escapeJson(value.toString()) + "\"";
        }
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 32) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.toString();
    }

    private static String intArrayToJson(int[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        return sb.append("]").toString();
    }

    private static String doubleArrayToJson(double[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        return sb.append("]").toString();
    }

    private static String longArrayToJson(long[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        return sb.append("]").toString();
    }

    private static String boolArrayToJson(boolean[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        return sb.append("]").toString();
    }

    private static String charArrayToJson(char[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append("\"").append(escapeJson(String.valueOf(arr[i]))).append("\"");
        }
        return sb.append("]").toString();
    }

    private static String objectArrayToJson(Object[] arr) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(toJsonValue(arr[i]));
        }
        return sb.append("]").toString();
    }

    private static String listToJson(List<?> list) {
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        for (Object item : list) {
            if (!first) sb.append(",");
            first = false;
            sb.append(toJsonValue(item));
        }
        return sb.append("]").toString();
    }

    private static String mapToJson(Map<?, ?> map) {
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (!first) sb.append(",");
            first = false;
            sb.append("\"").append(escapeJson(String.valueOf(entry.getKey()))).append("\":");
            sb.append(toJsonValue(entry.getValue()));
        }
        return sb.append("}").toString();
    }

    private static String setToJson(Set<?> set) {
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        for (Object item : set) {
            if (!first) sb.append(",");
            first = false;
            sb.append(toJsonValue(item));
        }
        return sb.append("]").toString();
    }
}
