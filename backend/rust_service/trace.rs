//! Trace module for capturing execution events in instrumented Rust code.
//!
//! This module is injected into user code during instrumentation. It provides
//! functions to record line executions, function calls, and return values.
//!
//! The events are stored in a global mutex-protected vector and can be
//! serialized to JSON at the end of execution.

use std::collections::HashMap;
use std::sync::Mutex;

/// Import lazy_static for global static initialization
#[macro_use]
extern crate lazy_static;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A trace event captured during execution
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TraceEvent {
    /// Event type: "line", "call", or "return"
    #[serde(rename = "type")]
    pub event_type: String,

    /// Line number in the source code
    pub line: u32,

    /// Function name (for call/return events)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub function: Option<String>,

    /// Local variables at this point in execution
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locals: Option<HashMap<String, Value>>,

    /// Return value (for return events)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub return_value: Option<Value>,
}

lazy_static! {
    /// Global storage for trace events
    static ref EVENTS: Mutex<Vec<TraceEvent>> = Mutex::new(Vec::new());
}

/// Record a line execution event with local variables
///
/// # Arguments
/// * `line` - The line number being executed
/// * `locals` - HashMap of variable names to their JSON-serialized values
pub fn trace_line(line: u32, locals: HashMap<&str, Value>) {
    let event = TraceEvent {
        event_type: "line".to_string(),
        line,
        function: None,
        locals: Some(
            locals
                .into_iter()
                .map(|(k, v)| (k.to_string(), v))
                .collect(),
        ),
        return_value: None,
    };

    if let Ok(mut events) = EVENTS.lock() {
        events.push(event);
    }
}

/// Record a function call event
///
/// # Arguments
/// * `func` - The name of the function being called
/// * `line` - The line number of the function definition
/// * `locals` - HashMap of parameter names to their values (function arguments)
pub fn trace_call(func: &str, line: u32, locals: HashMap<&str, Value>) {
    let event = TraceEvent {
        event_type: "call".to_string(),
        line,
        function: Some(func.to_string()),
        locals: Some(
            locals
                .into_iter()
                .map(|(k, v)| (k.to_string(), v))
                .collect(),
        ),
        return_value: None,
    };

    if let Ok(mut events) = EVENTS.lock() {
        events.push(event);
    }
}

/// Record a function return event
///
/// # Arguments
/// * `func` - The name of the function returning
/// * `line` - The line number of the return statement
/// * `value` - The return value (if any)
pub fn trace_return(func: &str, line: u32, value: Option<Value>) {
    let event = TraceEvent {
        event_type: "return".to_string(),
        line,
        function: Some(func.to_string()),
        locals: None,
        return_value: value,
    };

    if let Ok(mut events) = EVENTS.lock() {
        events.push(event);
    }
}

/// Get all recorded events as a JSON string
///
/// This is called at the end of execution to retrieve all trace data
pub fn get_events_json() -> String {
    if let Ok(events) = EVENTS.lock() {
        serde_json::to_string(&*events).unwrap_or_else(|_| "[]".to_string())
    } else {
        "[]".to_string()
    }
}

/// Clear all recorded events
pub fn clear_events() {
    if let Ok(mut events) = EVENTS.lock() {
        events.clear();
    }
}

/// Helper trait for converting values to JSON
/// Handles Rust's ownership/borrowing by taking references
pub trait ToTraceValue {
    fn to_trace_value(&self) -> Value;
}

// Implement for common primitive types
impl ToTraceValue for i8 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as i64).into())
    }
}

impl ToTraceValue for i16 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as i64).into())
    }
}

impl ToTraceValue for i32 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as i64).into())
    }
}

impl ToTraceValue for i64 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self).into())
    }
}

impl ToTraceValue for isize {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as i64).into())
    }
}

impl ToTraceValue for u8 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as u64).into())
    }
}

impl ToTraceValue for u16 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as u64).into())
    }
}

impl ToTraceValue for u32 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as u64).into())
    }
}

impl ToTraceValue for u64 {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self).into())
    }
}

impl ToTraceValue for usize {
    fn to_trace_value(&self) -> Value {
        Value::Number((*self as u64).into())
    }
}

impl ToTraceValue for f32 {
    fn to_trace_value(&self) -> Value {
        serde_json::Number::from_f64(*self as f64)
            .map(Value::Number)
            .unwrap_or(Value::Null)
    }
}

impl ToTraceValue for f64 {
    fn to_trace_value(&self) -> Value {
        serde_json::Number::from_f64(*self)
            .map(Value::Number)
            .unwrap_or(Value::Null)
    }
}

impl ToTraceValue for bool {
    fn to_trace_value(&self) -> Value {
        Value::Bool(*self)
    }
}

impl ToTraceValue for String {
    fn to_trace_value(&self) -> Value {
        Value::String(self.clone())
    }
}

impl ToTraceValue for &str {
    fn to_trace_value(&self) -> Value {
        Value::String(self.to_string())
    }
}

impl ToTraceValue for char {
    fn to_trace_value(&self) -> Value {
        Value::String(self.to_string())
    }
}

impl<T: ToTraceValue> ToTraceValue for Option<T> {
    fn to_trace_value(&self) -> Value {
        match self {
            Some(v) => v.to_trace_value(),
            None => Value::Null,
        }
    }
}

impl<T: ToTraceValue, E: std::fmt::Debug> ToTraceValue for Result<T, E> {
    fn to_trace_value(&self) -> Value {
        match self {
            Ok(v) => {
                let mut map = serde_json::Map::new();
                map.insert("Ok".to_string(), v.to_trace_value());
                Value::Object(map)
            }
            Err(e) => {
                let mut map = serde_json::Map::new();
                map.insert("Err".to_string(), Value::String(format!("{:?}", e)));
                Value::Object(map)
            }
        }
    }
}

impl<T: ToTraceValue> ToTraceValue for Vec<T> {
    fn to_trace_value(&self) -> Value {
        Value::Array(self.iter().map(|v| v.to_trace_value()).collect())
    }
}

impl<T: ToTraceValue> ToTraceValue for [T] {
    fn to_trace_value(&self) -> Value {
        Value::Array(self.iter().map(|v| v.to_trace_value()).collect())
    }
}

impl<K: ToString, V: ToTraceValue> ToTraceValue for HashMap<K, V> {
    fn to_trace_value(&self) -> Value {
        let map: serde_json::Map<String, Value> = self
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_trace_value()))
            .collect();
        Value::Object(map)
    }
}

impl<K: ToString, V: ToTraceValue> ToTraceValue for std::collections::BTreeMap<K, V> {
    fn to_trace_value(&self) -> Value {
        let map: serde_json::Map<String, Value> = self
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_trace_value()))
            .collect();
        Value::Object(map)
    }
}

// Tuple implementations
impl ToTraceValue for () {
    fn to_trace_value(&self) -> Value {
        Value::Null
    }
}

impl<A: ToTraceValue, B: ToTraceValue> ToTraceValue for (A, B) {
    fn to_trace_value(&self) -> Value {
        Value::Array(vec![self.0.to_trace_value(), self.1.to_trace_value()])
    }
}

impl<A: ToTraceValue, B: ToTraceValue, C: ToTraceValue> ToTraceValue for (A, B, C) {
    fn to_trace_value(&self) -> Value {
        Value::Array(vec![
            self.0.to_trace_value(),
            self.1.to_trace_value(),
            self.2.to_trace_value(),
        ])
    }
}

/// Macro to create a locals HashMap easily
/// Usage: trace_locals!("x" => x, "y" => y)
#[macro_export]
macro_rules! trace_locals {
    () => {
        std::collections::HashMap::new()
    };
    ($($name:expr => $value:expr),+ $(,)?) => {{
        let mut map = std::collections::HashMap::new();
        $(
            map.insert($name, $value.to_trace_value());
        )+
        map
    }};
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_trace_line() {
        clear_events();
        trace_line(10, trace_locals!("x" => 42i32, "y" => "hello"));

        let json = get_events_json();
        assert!(json.contains("\"line\":10"));
        assert!(json.contains("\"type\":\"line\""));
    }

    #[test]
    fn test_trace_call() {
        clear_events();
        trace_call("my_function", 5, trace_locals!("arg" => 100i32));

        let json = get_events_json();
        assert!(json.contains("\"function\":\"my_function\""));
        assert!(json.contains("\"type\":\"call\""));
    }

    #[test]
    fn test_trace_return() {
        clear_events();
        trace_return("my_function", 15, Some(Value::Number(42.into())));

        let json = get_events_json();
        assert!(json.contains("\"type\":\"return\""));
        assert!(json.contains("\"return_value\":42"));
    }
}
