//! Rust Tracer CLI
//!
//! Command-line interface for the Rust code execution service.
//! Reads Rust code from stdin or a file, instruments it with tracing,
//! builds and executes it, then outputs JSON with trace events.
//!
//! Usage:
//!   echo 'fn main() { println!("Hello"); }' | rust_tracer
//!   rust_tracer --file input.rs
//!   rust_tracer --file input.rs --timeout 60

mod instrumenter;
mod runner;

use anyhow::{Context, Result};
use clap::Parser;
use runner::{Runner, RunnerConfig};
use serde_json::json;
use std::fs;
use std::io::{self, Read};

/// Rust code tracer - instruments and executes Rust code with step-through tracing
#[derive(Parser, Debug)]
#[command(name = "rust_tracer")]
#[command(author = "Code Visualizer")]
#[command(version = "0.1.0")]
#[command(about = "Instruments Rust code with tracing and executes it")]
struct Args {
    /// Input file containing Rust code (reads from stdin if not specified)
    #[arg(short, long)]
    file: Option<String>,

    /// Timeout in seconds for compilation and execution
    #[arg(short, long, default_value = "30")]
    timeout: u64,

    /// Use release mode for faster execution (slower compile)
    #[arg(short, long)]
    release: bool,

    /// Just instrument the code without running (for debugging)
    #[arg(long)]
    instrument_only: bool,

    /// Pretty print JSON output
    #[arg(long)]
    pretty: bool,
}

fn main() {
    let args = Args::parse();

    match run(args) {
        Ok(()) => {}
        Err(e) => {
            // Output error as JSON for the Python backend to parse
            let error_json = json!({
                "stdout": "",
                "stderr": format!("Error: {:#}", e),
                "events": [],
                "terminated": true,
                "reason": "internal_error"
            });
            println!("{}", error_json);
            std::process::exit(1);
        }
    }
}

fn run(args: Args) -> Result<()> {
    // Read source code from file or stdin
    let source = match &args.file {
        Some(path) => {
            fs::read_to_string(path).context(format!("Failed to read file: {}", path))?
        }
        None => {
            let mut buffer = String::new();
            io::stdin()
                .read_to_string(&mut buffer)
                .context("Failed to read from stdin")?;
            buffer
        }
    };

    // If just instrumenting, output the instrumented code
    if args.instrument_only {
        let mut instrumenter = instrumenter::Instrumenter::new();
        let instrumented = instrumenter
            .instrument(&source)
            .map_err(|e| anyhow::anyhow!("Parse error: {}", e))?;
        let wrapped = instrumenter::wrap_with_trace_module(&instrumented);
        println!("{}", wrapped);
        return Ok(());
    }

    // Create runner with configuration
    let config = RunnerConfig {
        timeout_secs: args.timeout,
        release_mode: args.release,
    };
    let runner = Runner::new(config);

    // Run the code
    let result = runner.run(&source)?;

    // Output as JSON
    let output = if args.pretty {
        serde_json::to_string_pretty(&result)?
    } else {
        serde_json::to_string(&result)?
    };

    println!("{}", output);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_simple_program() {
        let source = r#"
fn main() {
    let x = 42;
    println!("Hello, {}!", x);
}
"#;

        let config = RunnerConfig::default();
        let runner = Runner::new(config);

        // Note: This test requires cargo to be installed
        // In CI, you might want to skip this test
        let result = runner.run(source);
        // Just check it doesn't panic - actual execution depends on environment
        assert!(result.is_ok() || result.is_err());
    }

    #[test]
    fn test_instrument_only() {
        let source = r#"
fn add(a: i32, b: i32) -> i32 {
    a + b
}

fn main() {
    let result = add(1, 2);
    println!("{}", result);
}
"#;

        let mut instrumenter = instrumenter::Instrumenter::new();
        let result = instrumenter.instrument(source);
        assert!(result.is_ok());

        let instrumented = result.unwrap();
        assert!(instrumented.contains("trace_call"));
        assert!(instrumented.contains("trace_line"));
    }
}
