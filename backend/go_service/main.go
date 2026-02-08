package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
)

// Request represents the incoming code execution request
type Request struct {
	Code    string `json:"code"`
	Timeout int    `json:"timeout,omitempty"`
}

func main() {
	// Check if running in HTTP mode or CLI mode
	if len(os.Args) > 1 && os.Args[1] == "--http" {
		runHTTPServer()
	} else {
		runCLI()
	}
}

// runCLI handles CLI mode - reads code from stdin or file argument
func runCLI() {
	var source string

	if len(os.Args) > 1 {
		// Read from file
		data, err := os.ReadFile(os.Args[1])
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error reading file: %v\n", err)
			os.Exit(1)
		}
		source = string(data)
	} else {
		// Read from stdin
		data, err := io.ReadAll(os.Stdin)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error reading stdin: %v\n", err)
			os.Exit(1)
		}
		source = string(data)
	}

	runner := NewRunner()
	result, err := runner.Run(source)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}

	// Output JSON result
	output, _ := json.MarshalIndent(result, "", "  ")
	fmt.Println(string(output))
}

// runHTTPServer starts an HTTP server for the Python backend to call
func runHTTPServer() {
	port := os.Getenv("GO_SERVICE_PORT")
	if port == "" {
		port = "8001"
	}

	http.HandleFunc("/run", handleRun)
	http.HandleFunc("/health", handleHealth)

	fmt.Printf("Go execution service listening on :%s\n", port)
	if err := http.ListenAndServe(":"+port, nil); err != nil {
		fmt.Fprintf(os.Stderr, "Server error: %v\n", err)
		os.Exit(1)
	}
}

// handleHealth handles health check requests
func handleHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

// handleRun handles code execution requests
func handleRun(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Set CORS headers
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	// Parse request body
	var req Request
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Invalid JSON: " + err.Error()})
		return
	}

	if req.Code == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "No code provided"})
		return
	}

	// Execute the code
	runner := NewRunner()
	result, err := runner.Run(req.Code)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}

	// Return result
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
}
