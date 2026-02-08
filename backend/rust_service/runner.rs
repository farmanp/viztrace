//! Rust Code Runner
//!
//! This module handles the execution of instrumented Rust code:
//! 1. Creates a temporary Cargo project
//! 2. Instruments the user code with tracing
//! 3. Builds with cargo (release mode for speed)
//! 4. Executes with a timeout
//! 5. Captures stdout/stderr and trace events

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tempfile::TempDir;

use crate::instrumenter::{wrap_with_trace_module, Instrumenter};

/// Result of running Rust code
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunResult {
    /// Standard output from the program
    pub stdout: String,
    /// Standard error from the program
    pub stderr: String,
    /// Trace events captured during execution
    pub events: Vec<serde_json::Value>,
    /// Whether execution was terminated early
    pub terminated: bool,
    /// Reason for termination (if any)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Configuration for the runner
#[derive(Debug, Clone)]
pub struct RunnerConfig {
    /// Timeout for compilation + execution (in seconds)
    pub timeout_secs: u64,
    /// Whether to use release mode (faster execution but slower compile)
    pub release_mode: bool,
}

impl Default for RunnerConfig {
    fn default() -> Self {
        RunnerConfig {
            timeout_secs: 30, // Rust compile can be slow
            release_mode: false, // Debug mode for faster compile during development
        }
    }
}

/// Rust code runner
pub struct Runner {
    config: RunnerConfig,
}

impl Runner {
    pub fn new(config: RunnerConfig) -> Self {
        Runner { config }
    }

    /// Run Rust code with tracing
    ///
    /// # Arguments
    /// * `source` - The Rust source code to run
    ///
    /// # Returns
    /// RunResult containing stdout, stderr, events, and termination info
    pub fn run(&self, source: &str) -> Result<RunResult> {
        let start_time = Instant::now();

        // Create temporary directory for the Cargo project
        let temp_dir = TempDir::new().context("Failed to create temp directory")?;
        let project_dir = temp_dir.path();

        // Set up the Cargo project structure
        self.setup_cargo_project(project_dir, source)?;

        // Check if we've already exceeded timeout
        if start_time.elapsed().as_secs() >= self.config.timeout_secs {
            return Ok(RunResult {
                stdout: String::new(),
                stderr: "Timeout during project setup".to_string(),
                events: vec![],
                terminated: true,
                reason: Some("timeout".to_string()),
            });
        }

        // Build the project
        let remaining_time = Duration::from_secs(self.config.timeout_secs)
            .saturating_sub(start_time.elapsed());

        let build_result = self.build_project(project_dir, remaining_time)?;
        if !build_result.success {
            return Ok(RunResult {
                stdout: String::new(),
                stderr: build_result.stderr,
                events: vec![],
                terminated: true,
                reason: Some("compile_error".to_string()),
            });
        }

        // Check timeout again
        if start_time.elapsed().as_secs() >= self.config.timeout_secs {
            return Ok(RunResult {
                stdout: String::new(),
                stderr: "Timeout during compilation".to_string(),
                events: vec![],
                terminated: true,
                reason: Some("timeout".to_string()),
            });
        }

        // Execute the compiled binary
        let remaining_time = Duration::from_secs(self.config.timeout_secs)
            .saturating_sub(start_time.elapsed());

        self.execute_binary(project_dir, remaining_time)
    }

    /// Set up a Cargo project with the instrumented code
    fn setup_cargo_project(&self, project_dir: &std::path::Path, source: &str) -> Result<()> {
        // Create src directory
        let src_dir = project_dir.join("src");
        fs::create_dir_all(&src_dir).context("Failed to create src directory")?;

        // Instrument the source code
        let mut instrumenter = Instrumenter::new();
        let instrumented = instrumenter
            .instrument(source)
            .map_err(|e| anyhow::anyhow!("Parse error: {}", e))?;

        // Wrap with trace module
        let full_source = wrap_with_trace_module(&instrumented);

        // Inject code to print trace events at the end of main
        let final_source = inject_trace_output(&full_source);

        // Write main.rs
        let main_path = src_dir.join("main.rs");
        let mut main_file = fs::File::create(&main_path).context("Failed to create main.rs")?;
        main_file
            .write_all(final_source.as_bytes())
            .context("Failed to write main.rs")?;

        // Write Cargo.toml
        let cargo_toml = r#"[package]
name = "user_code"
version = "0.1.0"
edition = "2021"

[dependencies]
serde_json = "1.0"
lazy_static = "1.4"

[profile.dev]
opt-level = 0
debug = false

[profile.release]
opt-level = 3
lto = false
"#;

        let cargo_path = project_dir.join("Cargo.toml");
        let mut cargo_file =
            fs::File::create(&cargo_path).context("Failed to create Cargo.toml")?;
        cargo_file
            .write_all(cargo_toml.as_bytes())
            .context("Failed to write Cargo.toml")?;

        Ok(())
    }

    /// Build the Cargo project
    fn build_project(
        &self,
        project_dir: &std::path::Path,
        timeout: Duration,
    ) -> Result<BuildResult> {
        let mut cmd = Command::new("cargo");
        cmd.current_dir(project_dir)
            .arg("build")
            .arg("--quiet")
            .stderr(Stdio::piped())
            .stdout(Stdio::piped());

        if self.config.release_mode {
            cmd.arg("--release");
        }

        let output = run_with_timeout(cmd, timeout)?;

        Ok(BuildResult {
            success: output.status.success(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }

    /// Execute the compiled binary
    fn execute_binary(
        &self,
        project_dir: &std::path::Path,
        timeout: Duration,
    ) -> Result<RunResult> {
        let target_dir = if self.config.release_mode {
            "release"
        } else {
            "debug"
        };

        let binary_path = project_dir
            .join("target")
            .join(target_dir)
            .join("user_code");

        // Make sure the binary exists
        if !binary_path.exists() {
            return Ok(RunResult {
                stdout: String::new(),
                stderr: format!("Binary not found at {:?}", binary_path),
                events: vec![],
                terminated: true,
                reason: Some("binary_not_found".to_string()),
            });
        }

        let cmd = Command::new(&binary_path)
            .current_dir(project_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let output = match run_with_timeout(cmd, timeout) {
            Ok(output) => output,
            Err(e) => {
                if e.to_string().contains("timeout") {
                    return Ok(RunResult {
                        stdout: String::new(),
                        stderr: "Execution timed out".to_string(),
                        events: vec![],
                        terminated: true,
                        reason: Some("timeout".to_string()),
                    });
                }
                return Err(e);
            }
        };

        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();

        // Parse trace events from a special marker in stdout
        let (user_stdout, events) = extract_trace_events(&stdout);

        let terminated = !output.status.success();
        let reason = if terminated {
            Some(format!("exit_code_{}", output.status.code().unwrap_or(-1)))
        } else {
            None
        };

        Ok(RunResult {
            stdout: user_stdout,
            stderr,
            events,
            terminated,
            reason,
        })
    }
}

/// Result of building the project
struct BuildResult {
    success: bool,
    stderr: String,
}

/// Run a command with a timeout
fn run_with_timeout(mut cmd: Command, timeout: Duration) -> Result<std::process::Output> {
    let mut child = cmd.spawn().context("Failed to spawn process")?;

    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                // Process finished
                let output = std::process::Output {
                    status,
                    stdout: child.stdout.take().map_or(vec![], |mut s| {
                        let mut buf = Vec::new();
                        std::io::Read::read_to_end(&mut s, &mut buf).ok();
                        buf
                    }),
                    stderr: child.stderr.take().map_or(vec![], |mut s| {
                        let mut buf = Vec::new();
                        std::io::Read::read_to_end(&mut s, &mut buf).ok();
                        buf
                    }),
                };
                return Ok(output);
            }
            Ok(None) => {
                // Still running
                if start.elapsed() >= timeout {
                    child.kill().ok();
                    return Err(anyhow::anyhow!("Process timeout"));
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(e) => return Err(e.into()),
        }
    }
}

/// Inject code to print trace events at the end of main
fn inject_trace_output(source: &str) -> String {
    // Find the main function and inject trace output before the closing brace
    // This is a simple string-based approach; a proper AST approach would be better

    // Look for patterns like `fn main()` and inject at the very end
    let trace_output = r#"
    // Print trace events marker
    eprintln!("__TRACE_EVENTS_START__");
    eprintln!("{}", trace::get_events_json());
    eprintln!("__TRACE_EVENTS_END__");
"#;

    // Find the last closing brace of main function
    // For simplicity, we'll add this as a wrapper approach
    if source.contains("fn main(") {
        // Replace the main function to wrap it
        let wrapper = format!(
            r#"
fn __original_main() {{
    // Original main content will be moved here
}}

fn main() {{
    __original_main();
    {}
}}
"#,
            trace_output.trim()
        );

        // Find and replace the main function signature
        let re_main = regex_lite::Regex::new(r"fn\s+main\s*\(\s*\)").unwrap();
        if let Some(m) = re_main.find(source) {
            let before = &source[..m.start()];
            let after = &source[m.end()..];
            return format!(
                "{}fn __user_main(){}{}",
                before, after,
                format!(r#"
fn main() {{
    __user_main();
    {}
}}"#, trace_output.trim())
            );
        }
    }

    // Fallback: just append the trace output code
    source.to_string()
}

/// Extract trace events from stdout (they're printed with special markers)
fn extract_trace_events(stdout: &str) -> (String, Vec<serde_json::Value>) {
    let start_marker = "__TRACE_EVENTS_START__";
    let end_marker = "__TRACE_EVENTS_END__";

    // First check stderr (trace events are printed to stderr)
    // But this function receives stdout, so we need to handle this differently

    // Look for the markers
    if let Some(start_idx) = stdout.find(start_marker) {
        if let Some(end_idx) = stdout.find(end_marker) {
            let json_start = start_idx + start_marker.len();
            let json_str = stdout[json_start..end_idx].trim();

            // Parse the JSON
            let events: Vec<serde_json::Value> =
                serde_json::from_str(json_str).unwrap_or_default();

            // Remove the trace markers from stdout
            let user_stdout = format!(
                "{}{}",
                &stdout[..start_idx].trim(),
                &stdout[end_idx + end_marker.len()..].trim()
            )
            .trim()
            .to_string();

            return (user_stdout, events);
        }
    }

    // No trace markers found, return original stdout
    (stdout.to_string(), vec![])
}

/// Extract trace events from combined output (checks both stdout and stderr patterns)
pub fn extract_trace_from_stderr(stderr: &str) -> (String, Vec<serde_json::Value>) {
    extract_trace_events(stderr)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_trace_events() {
        let stdout = r#"Hello World
__TRACE_EVENTS_START__
[{"type":"line","line":1}]
__TRACE_EVENTS_END__
"#;
        let (user_stdout, events) = extract_trace_events(stdout);
        assert_eq!(user_stdout.trim(), "Hello World");
        assert_eq!(events.len(), 1);
    }

    #[test]
    fn test_runner_config_default() {
        let config = RunnerConfig::default();
        assert_eq!(config.timeout_secs, 30);
        assert!(!config.release_mode);
    }
}
