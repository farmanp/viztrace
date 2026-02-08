//! AST Instrumenter for Rust code
//!
//! This module uses the `syn` crate to parse Rust source code into an AST,
//! then transforms it by injecting trace calls at strategic points:
//! - Before each statement (trace_line)
//! - At function entry (trace_call)
//! - At return statements (trace_return)
//!
//! The transformed code is then converted back to source using the `quote` crate.

use proc_macro2::{Span, TokenStream};
use quote::{quote, ToTokens};
use syn::spanned::Spanned;
use syn::visit_mut::VisitMut;
use syn::{
    parse_file, parse_quote, Block, Expr, ExprReturn, FnArg, Ident, ItemFn, Local, Pat, ReturnType,
    Signature, Stmt,
};

/// The instrumenter that transforms Rust AST to add tracing
pub struct Instrumenter {
    /// Current function name being processed
    current_function: Option<String>,
    /// Track local variables in scope for each function
    local_vars: Vec<String>,
}

impl Instrumenter {
    pub fn new() -> Self {
        Instrumenter {
            current_function: None,
            local_vars: Vec::new(),
        }
    }

    /// Instrument a Rust source file
    ///
    /// # Arguments
    /// * `source` - The Rust source code to instrument
    ///
    /// # Returns
    /// The instrumented source code as a string
    pub fn instrument(&mut self, source: &str) -> Result<String, syn::Error> {
        let mut syntax_tree = parse_file(source)?;

        // Visit and transform the AST
        self.visit_file_mut(&mut syntax_tree);

        // Convert back to source code
        let output = syntax_tree.to_token_stream();
        Ok(output.to_string())
    }

    /// Create a trace_line call for a given line number
    fn create_trace_line(&self, line: u32) -> Stmt {
        let vars = &self.local_vars;
        if vars.is_empty() {
            parse_quote! {
                trace::trace_line(#line, std::collections::HashMap::new());
            }
        } else {
            let var_entries: Vec<TokenStream> = vars
                .iter()
                .map(|v| {
                    let var_ident = Ident::new(v, Span::call_site());
                    let var_name = v.as_str();
                    quote! {
                        #var_name => (&(#var_ident)).to_trace_value()
                    }
                })
                .collect();

            parse_quote! {
                trace::trace_line(#line, trace::trace_locals!(#(#var_entries),*));
            }
        }
    }

    /// Create a trace_call statement for function entry
    fn create_trace_call(&self, func_name: &str, line: u32, params: &[String]) -> Stmt {
        if params.is_empty() {
            parse_quote! {
                trace::trace_call(#func_name, #line, std::collections::HashMap::new());
            }
        } else {
            let param_entries: Vec<TokenStream> = params
                .iter()
                .map(|p| {
                    let param_ident = Ident::new(p, Span::call_site());
                    let param_name = p.as_str();
                    quote! {
                        #param_name => (&(#param_ident)).to_trace_value()
                    }
                })
                .collect();

            parse_quote! {
                trace::trace_call(#func_name, #line, trace::trace_locals!(#(#param_entries),*));
            }
        }
    }

    /// Create a trace_return statement
    fn create_trace_return(&self, func_name: &str, line: u32, has_value: bool) -> Stmt {
        if has_value {
            parse_quote! {
                trace::trace_return(#func_name, #line, Some(serde_json::json!("returned")));
            }
        } else {
            parse_quote! {
                trace::trace_return(#func_name, #line, None);
            }
        }
    }

    /// Extract parameter names from function signature
    fn extract_param_names(sig: &Signature) -> Vec<String> {
        sig.inputs
            .iter()
            .filter_map(|arg| match arg {
                FnArg::Typed(pat_type) => extract_pat_name(&pat_type.pat),
                FnArg::Receiver(_) => Some("self".to_string()),
            })
            .collect()
    }

    /// Check if the function has a return type (not unit)
    fn has_return_value(sig: &Signature) -> bool {
        match &sig.output {
            ReturnType::Default => false,
            ReturnType::Type(_, ty) => {
                // Check if it's a unit type ()
                let ty_str = ty.to_token_stream().to_string();
                ty_str.trim() != "()"
            }
        }
    }
}

/// Extract variable name from a pattern
fn extract_pat_name(pat: &Pat) -> Option<String> {
    match pat {
        Pat::Ident(ident) => Some(ident.ident.to_string()),
        Pat::Reference(r) => extract_pat_name(&r.pat),
        Pat::Type(t) => extract_pat_name(&t.pat),
        _ => None,
    }
}

/// Get line number from span
fn get_line_number<S: Spanned>(node: &S) -> u32 {
    node.span().start().line as u32
}

impl VisitMut for Instrumenter {
    fn visit_item_fn_mut(&mut self, node: &mut ItemFn) {
        let func_name = node.sig.ident.to_string();
        let line = get_line_number(&node.sig);
        let params = Self::extract_param_names(&node.sig);
        let has_return = Self::has_return_value(&node.sig);

        // Save current state
        let prev_function = self.current_function.take();
        let prev_vars = std::mem::take(&mut self.local_vars);

        // Set new function context
        self.current_function = Some(func_name.clone());
        self.local_vars = params.clone();

        // Visit the function body first to collect all local variables
        syn::visit_mut::visit_block_mut(self, &mut node.block);

        // Now instrument the function body
        let mut new_stmts = Vec::new();

        // Add trace_call at the beginning
        new_stmts.push(self.create_trace_call(&func_name, line, &params));

        // Process each statement
        for stmt in node.block.stmts.drain(..) {
            let stmt_line = get_line_number(&stmt);

            // Track new local variables from let statements
            if let Stmt::Local(ref local) = stmt {
                if let Some(name) = extract_pat_name(&local.pat) {
                    if !self.local_vars.contains(&name) {
                        self.local_vars.push(name);
                    }
                }
            }

            // Add trace_line before the statement
            new_stmts.push(self.create_trace_line(stmt_line));

            // Handle return statements specially
            if let Stmt::Expr(Expr::Return(ret), semi) = &stmt {
                let ret_line = get_line_number(ret);
                new_stmts.push(self.create_trace_return(&func_name, ret_line, ret.expr.is_some()));
                new_stmts.push(stmt);
            } else {
                new_stmts.push(stmt);
            }
        }

        // If the last expression is implicit return (no semicolon), add trace_return
        if has_return {
            if let Some(Stmt::Expr(_, None)) = new_stmts.last() {
                // Last statement is expression without semicolon - implicit return
                let last_stmt = new_stmts.pop().unwrap();
                let ret_line = get_line_number(&last_stmt);
                new_stmts.push(self.create_trace_return(&func_name, ret_line, true));
                new_stmts.push(last_stmt);
            }
        }

        node.block.stmts = new_stmts;

        // Restore previous state
        self.current_function = prev_function;
        self.local_vars = prev_vars;
    }

    fn visit_block_mut(&mut self, node: &mut Block) {
        // Collect local variables first
        for stmt in &node.stmts {
            if let Stmt::Local(local) = stmt {
                if let Some(name) = extract_pat_name(&local.pat) {
                    if !self.local_vars.contains(&name) {
                        self.local_vars.push(name.clone());
                    }
                }
            }
        }

        // Then visit children
        syn::visit_mut::visit_block_mut(self, node);
    }
}

/// Generate the trace module source code that will be included in instrumented code
pub fn get_trace_module_source() -> &'static str {
    r#"
mod trace {
    use std::collections::HashMap;
    use std::sync::Mutex;
    use serde_json::Value;

    #[macro_use]
    lazy_static::lazy_static! {
        static ref EVENTS: Mutex<Vec<serde_json::Value>> = Mutex::new(Vec::new());
    }

    pub fn trace_line(line: u32, locals: HashMap<&str, Value>) {
        let mut map = serde_json::Map::new();
        map.insert("type".to_string(), Value::String("line".to_string()));
        map.insert("line".to_string(), Value::Number(line.into()));

        let locals_map: serde_json::Map<String, Value> = locals
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect();
        map.insert("locals".to_string(), Value::Object(locals_map));

        if let Ok(mut events) = EVENTS.lock() {
            events.push(Value::Object(map));
        }
    }

    pub fn trace_call(func: &str, line: u32, locals: HashMap<&str, Value>) {
        let mut map = serde_json::Map::new();
        map.insert("type".to_string(), Value::String("call".to_string()));
        map.insert("line".to_string(), Value::Number(line.into()));
        map.insert("function".to_string(), Value::String(func.to_string()));

        let locals_map: serde_json::Map<String, Value> = locals
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect();
        map.insert("locals".to_string(), Value::Object(locals_map));

        if let Ok(mut events) = EVENTS.lock() {
            events.push(Value::Object(map));
        }
    }

    pub fn trace_return(func: &str, line: u32, value: Option<Value>) {
        let mut map = serde_json::Map::new();
        map.insert("type".to_string(), Value::String("return".to_string()));
        map.insert("line".to_string(), Value::Number(line.into()));
        map.insert("function".to_string(), Value::String(func.to_string()));

        if let Some(v) = value {
            map.insert("return_value".to_string(), v);
        }

        if let Ok(mut events) = EVENTS.lock() {
            events.push(Value::Object(map));
        }
    }

    pub fn get_events_json() -> String {
        if let Ok(events) = EVENTS.lock() {
            serde_json::to_string(&*events).unwrap_or_else(|_| "[]".to_string())
        } else {
            "[]".to_string()
        }
    }

    /// Trait for converting values to JSON
    pub trait ToTraceValue {
        fn to_trace_value(&self) -> Value;
    }

    // Implement for primitive types
    impl ToTraceValue for i8 { fn to_trace_value(&self) -> Value { Value::Number((*self as i64).into()) } }
    impl ToTraceValue for i16 { fn to_trace_value(&self) -> Value { Value::Number((*self as i64).into()) } }
    impl ToTraceValue for i32 { fn to_trace_value(&self) -> Value { Value::Number((*self as i64).into()) } }
    impl ToTraceValue for i64 { fn to_trace_value(&self) -> Value { Value::Number((*self).into()) } }
    impl ToTraceValue for isize { fn to_trace_value(&self) -> Value { Value::Number((*self as i64).into()) } }
    impl ToTraceValue for u8 { fn to_trace_value(&self) -> Value { Value::Number((*self as u64).into()) } }
    impl ToTraceValue for u16 { fn to_trace_value(&self) -> Value { Value::Number((*self as u64).into()) } }
    impl ToTraceValue for u32 { fn to_trace_value(&self) -> Value { Value::Number((*self as u64).into()) } }
    impl ToTraceValue for u64 { fn to_trace_value(&self) -> Value { Value::Number((*self).into()) } }
    impl ToTraceValue for usize { fn to_trace_value(&self) -> Value { Value::Number((*self as u64).into()) } }
    impl ToTraceValue for f32 { fn to_trace_value(&self) -> Value {
        serde_json::Number::from_f64(*self as f64).map(Value::Number).unwrap_or(Value::Null)
    }}
    impl ToTraceValue for f64 { fn to_trace_value(&self) -> Value {
        serde_json::Number::from_f64(*self).map(Value::Number).unwrap_or(Value::Null)
    }}
    impl ToTraceValue for bool { fn to_trace_value(&self) -> Value { Value::Bool(*self) } }
    impl ToTraceValue for String { fn to_trace_value(&self) -> Value { Value::String(self.clone()) } }
    impl ToTraceValue for &str { fn to_trace_value(&self) -> Value { Value::String(self.to_string()) } }
    impl ToTraceValue for char { fn to_trace_value(&self) -> Value { Value::String(self.to_string()) } }

    impl<T: ToTraceValue> ToTraceValue for Option<T> {
        fn to_trace_value(&self) -> Value {
            match self { Some(v) => v.to_trace_value(), None => Value::Null }
        }
    }

    impl<T: ToTraceValue> ToTraceValue for Vec<T> {
        fn to_trace_value(&self) -> Value {
            Value::Array(self.iter().map(|v| v.to_trace_value()).collect())
        }
    }

    impl<T: ToTraceValue> ToTraceValue for &[T] {
        fn to_trace_value(&self) -> Value {
            Value::Array(self.iter().map(|v| v.to_trace_value()).collect())
        }
    }

    impl<K: ToString, V: ToTraceValue> ToTraceValue for std::collections::HashMap<K, V> {
        fn to_trace_value(&self) -> Value {
            let map: serde_json::Map<String, Value> = self
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_trace_value()))
                .collect();
            Value::Object(map)
        }
    }

    impl<T: ToTraceValue> ToTraceValue for &T {
        fn to_trace_value(&self) -> Value {
            (*self).to_trace_value()
        }
    }

    #[macro_export]
    macro_rules! trace_locals {
        () => { std::collections::HashMap::new() };
        ($($name:expr => $value:expr),+ $(,)?) => {{
            let mut map = std::collections::HashMap::new();
            $(
                map.insert($name, $value);
            )+
            map
        }};
    }

    pub use trace_locals;
}
"#
}

/// Wrap user code with the trace module and necessary boilerplate
pub fn wrap_with_trace_module(instrumented_code: &str) -> String {
    format!(
        r#"// Auto-generated instrumented code for tracing
#[macro_use]
extern crate lazy_static;

{trace_module}

{user_code}

// Print trace events at the end of main
// This is handled by the runner which captures stdout
"#,
        trace_module = get_trace_module_source(),
        user_code = instrumented_code
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_instrument_simple_function() {
        let source = r#"
fn add(a: i32, b: i32) -> i32 {
    let sum = a + b;
    sum
}
"#;
        let mut instrumenter = Instrumenter::new();
        let result = instrumenter.instrument(source);
        assert!(result.is_ok());
        let output = result.unwrap();
        assert!(output.contains("trace_call"));
        assert!(output.contains("trace_line"));
    }

    #[test]
    fn test_instrument_with_return() {
        let source = r#"
fn factorial(n: u32) -> u32 {
    if n <= 1 {
        return 1;
    }
    n * factorial(n - 1)
}
"#;
        let mut instrumenter = Instrumenter::new();
        let result = instrumenter.instrument(source);
        assert!(result.is_ok());
        let output = result.unwrap();
        assert!(output.contains("trace_return"));
    }
}
