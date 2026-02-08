package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// RunResult contains the execution result
type RunResult struct {
	Stdout     string        `json:"stdout"`
	Stderr     string        `json:"stderr"`
	Events     []interface{} `json:"events"`
	Terminated bool          `json:"terminated"`
	Reason     string        `json:"reason,omitempty"`
}

// Runner handles Go code execution with tracing
type Runner struct {
	timeout    time.Duration
	moduleName string
}

// NewRunner creates a new runner with default settings
func NewRunner() *Runner {
	return &Runner{
		timeout:    2 * time.Second,
		moduleName: "usercode",
	}
}

// Run executes Go code with tracing instrumentation
func (r *Runner) Run(source string) (*RunResult, error) {
	// Create temporary directory
	tmpDir, err := os.MkdirTemp("", "go-trace-*")
	if err != nil {
		return nil, fmt.Errorf("failed to create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	// Setup the module structure
	if err := r.setupModule(tmpDir, source); err != nil {
		return &RunResult{
			Stderr:     err.Error(),
			Terminated: true,
			Reason:     "setup_error",
		}, nil
	}

	// Build the code
	buildResult, err := r.build(tmpDir)
	if err != nil {
		return &RunResult{
			Stderr:     buildResult + "\n" + err.Error(),
			Terminated: true,
			Reason:     "build_error",
		}, nil
	}

	// Execute with timeout
	return r.execute(tmpDir)
}

// setupModule creates the module structure in the temp directory
func (r *Runner) setupModule(tmpDir, source string) error {
	// Create go.mod
	goMod := fmt.Sprintf("module %s\n\ngo 1.21\n", r.moduleName)
	if err := os.WriteFile(filepath.Join(tmpDir, "go.mod"), []byte(goMod), 0644); err != nil {
		return fmt.Errorf("failed to write go.mod: %w", err)
	}

	// Create trace package directory
	traceDir := filepath.Join(tmpDir, "trace")
	if err := os.MkdirAll(traceDir, 0755); err != nil {
		return fmt.Errorf("failed to create trace dir: %w", err)
	}

	// Copy trace package (from the embedded content)
	if err := os.WriteFile(filepath.Join(traceDir, "trace.go"), []byte(tracePackageSource), 0644); err != nil {
		return fmt.Errorf("failed to write trace.go: %w", err)
	}

	// Instrument the user code
	instrumentedSource, err := InstrumentSource(source, r.moduleName)
	if err != nil {
		return fmt.Errorf("instrumentation failed: %w", err)
	}

	// Write instrumented main.go
	if err := os.WriteFile(filepath.Join(tmpDir, "main.go"), []byte(instrumentedSource), 0644); err != nil {
		return fmt.Errorf("failed to write main.go: %w", err)
	}

	return nil
}

// build compiles the Go code
func (r *Runner) build(tmpDir string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "go", "build", "-o", "program", ".")
	cmd.Dir = tmpDir
	cmd.Env = append(os.Environ(), "GOPROXY=off", "GOFLAGS=-mod=mod")

	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		return stderr.String(), fmt.Errorf("build failed: %w", err)
	}

	return "", nil
}

// execute runs the compiled program with timeout
func (r *Runner) execute(tmpDir string) (*RunResult, error) {
	ctx, cancel := context.WithTimeout(context.Background(), r.timeout)
	defer cancel()

	programPath := filepath.Join(tmpDir, "program")
	cmd := exec.CommandContext(ctx, programPath)
	cmd.Dir = tmpDir

	// Restrict environment for security
	cmd.Env = []string{
		"PATH=/usr/bin:/bin",
		"HOME=" + tmpDir,
		"TMPDIR=" + tmpDir,
	}

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()

	result := &RunResult{
		Stderr: stderr.String(),
	}

	if ctx.Err() == context.DeadlineExceeded {
		result.Terminated = true
		result.Reason = "timeout"
		return result, nil
	}

	if err != nil {
		result.Terminated = true
		result.Reason = "runtime_error"
		if result.Stderr == "" {
			result.Stderr = err.Error()
		}
	}

	// Parse stdout to extract trace events
	stdoutStr := stdout.String()
	result.Stdout, result.Events = parseTraceOutput(stdoutStr)

	return result, nil
}

// parseTraceOutput extracts trace events from stdout
func parseTraceOutput(output string) (string, []interface{}) {
	// Look for trace markers
	re := regexp.MustCompile(`__TRACE_EVENTS__\n([\s\S]*?)\n__TRACE_END__`)
	match := re.FindStringSubmatch(output)

	if len(match) < 2 {
		// No trace events found, return all output as stdout
		return output, nil
	}

	// Extract events JSON
	eventsJSON := match[1]
	var events []interface{}
	if err := json.Unmarshal([]byte(eventsJSON), &events); err != nil {
		// Failed to parse events, include in stderr
		return output, nil
	}

	// Remove trace markers from stdout
	cleanOutput := re.ReplaceAllString(output, "")
	cleanOutput = strings.TrimSpace(cleanOutput)

	return cleanOutput, events
}

// tracePackageSource contains the trace package source code
const tracePackageSource = `// Package trace provides tracing functionality for Go code visualization.
package trace

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sync"
)

// TraceEvent represents a single trace event during execution
type TraceEvent struct {
	Type        string                 ` + "`json:\"type\"`" + `
	Line        int                    ` + "`json:\"line\"`" + `
	Function    string                 ` + "`json:\"function,omitempty\"`" + `
	Locals      map[string]interface{} ` + "`json:\"locals,omitempty\"`" + `
	ReturnValue interface{}            ` + "`json:\"return_value,omitempty\"`" + `
}

var (
	events []TraceEvent
	mu     sync.Mutex
)

// Line records a line execution event with local variable state
func Line(line int, locals map[string]interface{}) {
	mu.Lock()
	defer mu.Unlock()
	events = append(events, TraceEvent{
		Type:   "line",
		Line:   line,
		Locals: serializeLocals(locals),
	})
}

// Call records a function call event
func Call(funcName string, line int, locals map[string]interface{}) {
	mu.Lock()
	defer mu.Unlock()
	events = append(events, TraceEvent{
		Type:     "call",
		Line:     line,
		Function: funcName,
		Locals:   serializeLocals(locals),
	})
}

// Return records a function return event
func Return(funcName string, line int, value interface{}) {
	mu.Lock()
	defer mu.Unlock()
	events = append(events, TraceEvent{
		Type:        "return",
		Line:        line,
		Function:    funcName,
		ReturnValue: serializeValue(value),
	})
}

// GetEventsJSON returns all recorded events as a JSON string
func GetEventsJSON() string {
	mu.Lock()
	defer mu.Unlock()
	data, err := json.Marshal(events)
	if err != nil {
		return "[]"
	}
	return string(data)
}

// Reset clears all recorded events
func Reset() {
	mu.Lock()
	defer mu.Unlock()
	events = nil
}

// serializeLocals converts local variables to JSON-serializable format
func serializeLocals(locals map[string]interface{}) map[string]interface{} {
	result := make(map[string]interface{})
	for k, v := range locals {
		result[k] = serializeValue(v)
	}
	return result
}

// serializeValue converts a value to JSON-serializable format
func serializeValue(v interface{}) interface{} {
	if v == nil {
		return nil
	}

	val := reflect.ValueOf(v)

	switch val.Kind() {
	case reflect.Bool, reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64,
		reflect.Float32, reflect.Float64, reflect.String:
		return v

	case reflect.Slice, reflect.Array:
		result := make([]interface{}, val.Len())
		for i := 0; i < val.Len(); i++ {
			result[i] = serializeValue(val.Index(i).Interface())
		}
		return result

	case reflect.Map:
		result := make(map[string]interface{})
		for _, key := range val.MapKeys() {
			keyStr := fmt.Sprintf("%v", key.Interface())
			result[keyStr] = serializeValue(val.MapIndex(key).Interface())
		}
		return result

	case reflect.Struct:
		result := make(map[string]interface{})
		t := val.Type()
		for i := 0; i < val.NumField(); i++ {
			field := t.Field(i)
			if field.IsExported() {
				result[field.Name] = serializeValue(val.Field(i).Interface())
			}
		}
		return result

	case reflect.Ptr, reflect.Interface:
		if val.IsNil() {
			return nil
		}
		return serializeValue(val.Elem().Interface())

	default:
		return fmt.Sprintf("<%s>", val.Type().String())
	}
}
`
