package javaservice;

import java.util.Map;

/**
 * TraceEvent POJO - represents a single trace event during code execution.
 * Matches the frontend TraceEvent interface format.
 */
public class TraceEvent {
    private String type;      // "line", "call", or "return"
    private int line;
    private String function;  // Optional: method name for call/return events
    private Map<String, Object> locals;  // Local variables at this point
    private String returnValue;  // Optional: return value for return events

    public TraceEvent() {}

    public TraceEvent(String type, int line) {
        this.type = type;
        this.line = line;
    }

    public TraceEvent(String type, int line, String function) {
        this.type = type;
        this.line = line;
        this.function = function;
    }

    // Getters and setters
    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public int getLine() {
        return line;
    }

    public void setLine(int line) {
        this.line = line;
    }

    public String getFunction() {
        return function;
    }

    public void setFunction(String function) {
        this.function = function;
    }

    public Map<String, Object> getLocals() {
        return locals;
    }

    public void setLocals(Map<String, Object> locals) {
        this.locals = locals;
    }

    public String getReturnValue() {
        return returnValue;
    }

    public void setReturnValue(String returnValue) {
        this.returnValue = returnValue;
    }

    /**
     * Convert to JSON string format matching frontend expectations.
     */
    public String toJson() {
        StringBuilder sb = new StringBuilder();
        sb.append("{");
        sb.append("\"type\":\"").append(escapeJson(type)).append("\"");
        sb.append(",\"line\":").append(line);

        if (function != null) {
            sb.append(",\"function\":\"").append(escapeJson(function)).append("\"");
        }

        if (locals != null && !locals.isEmpty()) {
            sb.append(",\"locals\":").append(mapToJson(locals));
        }

        if (returnValue != null) {
            sb.append(",\"return_value\":\"").append(escapeJson(returnValue)).append("\"");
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

    private static String mapToJson(Map<String, Object> map) {
        StringBuilder sb = new StringBuilder();
        sb.append("{");
        boolean first = true;
        for (Map.Entry<String, Object> entry : map.entrySet()) {
            if (!first) sb.append(",");
            first = false;
            sb.append("\"").append(escapeJson(entry.getKey())).append("\":");
            sb.append(valueToJson(entry.getValue()));
        }
        sb.append("}");
        return sb.toString();
    }

    private static String valueToJson(Object value) {
        if (value == null) {
            return "null";
        } else if (value instanceof String) {
            return "\"" + escapeJson((String) value) + "\"";
        } else if (value instanceof Number) {
            return value.toString();
        } else if (value instanceof Boolean) {
            return value.toString();
        } else if (value instanceof Map) {
            @SuppressWarnings("unchecked")
            Map<String, Object> mapValue = (Map<String, Object>) value;
            return mapToJson(mapValue);
        } else if (value instanceof Object[]) {
            return arrayToJson((Object[]) value);
        } else if (value instanceof int[]) {
            return intArrayToJson((int[]) value);
        } else if (value instanceof double[]) {
            return doubleArrayToJson((double[]) value);
        } else if (value instanceof Iterable) {
            return iterableToJson((Iterable<?>) value);
        } else {
            return "\"" + escapeJson(value.toString()) + "\"";
        }
    }

    private static String arrayToJson(Object[] arr) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(valueToJson(arr[i]));
        }
        sb.append("]");
        return sb.toString();
    }

    private static String intArrayToJson(int[] arr) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        sb.append("]");
        return sb.toString();
    }

    private static String doubleArrayToJson(double[] arr) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(arr[i]);
        }
        sb.append("]");
        return sb.toString();
    }

    private static String iterableToJson(Iterable<?> iterable) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        boolean first = true;
        for (Object item : iterable) {
            if (!first) sb.append(",");
            first = false;
            sb.append(valueToJson(item));
        }
        sb.append("]");
        return sb.toString();
    }
}
