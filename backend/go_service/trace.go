// Package trace provides tracing functionality that gets injected into user code.
// This file is copied into the temp directory when running user code.
package trace

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sync"
)

// TraceEvent represents a single trace event during execution
type TraceEvent struct {
	Type        string                 `json:"type"`
	Line        int                    `json:"line"`
	Function    string                 `json:"function,omitempty"`
	Locals      map[string]interface{} `json:"locals,omitempty"`
	ReturnValue interface{}            `json:"return_value,omitempty"`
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
