package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"strconv"
	"strings"
)

// Instrumenter handles AST transformation to add tracing calls
type Instrumenter struct {
	fset          *token.FileSet
	traceImported bool
	moduleName    string
}

// NewInstrumenter creates a new instrumenter with the given module name
func NewInstrumenter(moduleName string) *Instrumenter {
	return &Instrumenter{
		fset:       token.NewFileSet(),
		moduleName: moduleName,
	}
}

// Instrument parses Go source code and adds tracing instrumentation
func (inst *Instrumenter) Instrument(source string) (string, error) {
	// Parse the source code
	file, err := parser.ParseFile(inst.fset, "main.go", source, parser.ParseComments)
	if err != nil {
		return "", fmt.Errorf("parse error: %w", err)
	}

	// Add trace package import
	inst.addTraceImport(file)

	// Instrument all function declarations
	for _, decl := range file.Decls {
		if fn, ok := decl.(*ast.FuncDecl); ok {
			inst.instrumentFunction(fn)
		}
	}

	// Generate the modified source
	var buf bytes.Buffer
	cfg := &printer.Config{
		Mode:     printer.UseSpaces | printer.TabIndent,
		Tabwidth: 4,
	}
	if err := cfg.Fprint(&buf, inst.fset, file); err != nil {
		return "", fmt.Errorf("print error: %w", err)
	}

	return buf.String(), nil
}

// addTraceImport adds the trace package import to the file
func (inst *Instrumenter) addTraceImport(file *ast.File) {
	traceImport := &ast.ImportSpec{
		Path: &ast.BasicLit{
			Kind:  token.STRING,
			Value: fmt.Sprintf(`"%s/trace"`, inst.moduleName),
		},
	}

	// Find or create import declaration
	var importDecl *ast.GenDecl
	for _, decl := range file.Decls {
		if genDecl, ok := decl.(*ast.GenDecl); ok && genDecl.Tok == token.IMPORT {
			importDecl = genDecl
			break
		}
	}

	if importDecl == nil {
		// Create new import declaration
		importDecl = &ast.GenDecl{
			Tok:   token.IMPORT,
			Specs: []ast.Spec{traceImport},
		}
		// Insert after package declaration
		file.Decls = append([]ast.Decl{importDecl}, file.Decls...)
	} else {
		// Add to existing imports
		importDecl.Specs = append(importDecl.Specs, traceImport)
	}
}

// instrumentFunction adds tracing to a function declaration
func (inst *Instrumenter) instrumentFunction(fn *ast.FuncDecl) {
	if fn.Body == nil {
		return
	}

	funcName := fn.Name.Name
	startLine := inst.fset.Position(fn.Pos()).Line

	// Get parameter names for the initial locals
	paramNames := inst.getParamNames(fn)

	// Create call trace statement at function entry
	callStmt := inst.createCallStatement(funcName, startLine, paramNames)

	// Instrument the body statements
	newBody := inst.instrumentBlock(fn.Body.List, funcName, paramNames)

	// Insert call statement at the beginning
	fn.Body.List = append([]ast.Stmt{callStmt}, newBody...)
}

// getParamNames extracts parameter names from a function declaration
func (inst *Instrumenter) getParamNames(fn *ast.FuncDecl) []string {
	var names []string
	if fn.Type.Params != nil {
		for _, field := range fn.Type.Params.List {
			for _, name := range field.Names {
				names = append(names, name.Name)
			}
		}
	}
	return names
}

// instrumentBlock instruments a list of statements
func (inst *Instrumenter) instrumentBlock(stmts []ast.Stmt, funcName string, localVars []string) []ast.Stmt {
	var result []ast.Stmt

	for _, stmt := range stmts {
		line := inst.fset.Position(stmt.Pos()).Line

		// Add line trace before each statement
		lineStmt := inst.createLineStatement(line, localVars)
		result = append(result, lineStmt)

		// Handle different statement types
		switch s := stmt.(type) {
		case *ast.ReturnStmt:
			// Wrap return statements
			result = append(result, inst.instrumentReturn(s, funcName, localVars)...)

		case *ast.IfStmt:
			// Instrument if statement body and else
			s.Body.List = inst.instrumentBlock(s.Body.List, funcName, localVars)
			if s.Else != nil {
				switch e := s.Else.(type) {
				case *ast.BlockStmt:
					e.List = inst.instrumentBlock(e.List, funcName, localVars)
				case *ast.IfStmt:
					// else if - wrap in block and instrument
					inst.instrumentIfStmt(e, funcName, localVars)
				}
			}
			result = append(result, s)

		case *ast.ForStmt:
			// Instrument for loop body
			s.Body.List = inst.instrumentBlock(s.Body.List, funcName, localVars)
			result = append(result, s)

		case *ast.RangeStmt:
			// Track range variables
			rangeVars := make([]string, 0, len(localVars)+2)
			rangeVars = append(rangeVars, localVars...)
			if key, ok := s.Key.(*ast.Ident); ok && key.Name != "_" {
				rangeVars = append(rangeVars, key.Name)
			}
			if val, ok := s.Value.(*ast.Ident); ok && val.Name != "_" {
				rangeVars = append(rangeVars, val.Name)
			}
			s.Body.List = inst.instrumentBlock(s.Body.List, funcName, rangeVars)
			result = append(result, s)

		case *ast.SwitchStmt:
			// Instrument switch cases
			if s.Body != nil {
				for _, c := range s.Body.List {
					if caseClause, ok := c.(*ast.CaseClause); ok {
						caseClause.Body = inst.instrumentBlock(caseClause.Body, funcName, localVars)
					}
				}
			}
			result = append(result, s)

		case *ast.SelectStmt:
			// Instrument select cases
			if s.Body != nil {
				for _, c := range s.Body.List {
					if commClause, ok := c.(*ast.CommClause); ok {
						commClause.Body = inst.instrumentBlock(commClause.Body, funcName, localVars)
					}
				}
			}
			result = append(result, s)

		case *ast.AssignStmt:
			// Track new variables from assignments
			newVars := make([]string, 0, len(localVars))
			newVars = append(newVars, localVars...)
			if s.Tok == token.DEFINE { // :=
				for _, lhs := range s.Lhs {
					if ident, ok := lhs.(*ast.Ident); ok && ident.Name != "_" {
						newVars = append(newVars, ident.Name)
					}
				}
			}
			result = append(result, s)
			// Update localVars for subsequent statements
			localVars = newVars

		case *ast.DeclStmt:
			// Track variables from var declarations
			if genDecl, ok := s.Decl.(*ast.GenDecl); ok && genDecl.Tok == token.VAR {
				for _, spec := range genDecl.Specs {
					if valSpec, ok := spec.(*ast.ValueSpec); ok {
						for _, name := range valSpec.Names {
							if name.Name != "_" {
								localVars = append(localVars, name.Name)
							}
						}
					}
				}
			}
			result = append(result, s)

		default:
			result = append(result, stmt)
		}
	}

	return result
}

// instrumentIfStmt instruments an if statement recursively
func (inst *Instrumenter) instrumentIfStmt(s *ast.IfStmt, funcName string, localVars []string) {
	s.Body.List = inst.instrumentBlock(s.Body.List, funcName, localVars)
	if s.Else != nil {
		switch e := s.Else.(type) {
		case *ast.BlockStmt:
			e.List = inst.instrumentBlock(e.List, funcName, localVars)
		case *ast.IfStmt:
			inst.instrumentIfStmt(e, funcName, localVars)
		}
	}
}

// instrumentReturn wraps return statements with trace.Return
func (inst *Instrumenter) instrumentReturn(ret *ast.ReturnStmt, funcName string, localVars []string) []ast.Stmt {
	line := inst.fset.Position(ret.Pos()).Line

	var stmts []ast.Stmt

	if len(ret.Results) == 0 {
		// No return value
		returnStmt := &ast.ExprStmt{
			X: &ast.CallExpr{
				Fun: &ast.SelectorExpr{
					X:   ast.NewIdent("trace"),
					Sel: ast.NewIdent("Return"),
				},
				Args: []ast.Expr{
					&ast.BasicLit{Kind: token.STRING, Value: strconv.Quote(funcName)},
					&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(line)},
					ast.NewIdent("nil"),
				},
			},
		}
		stmts = append(stmts, returnStmt, ret)
	} else if len(ret.Results) == 1 {
		// Single return value - capture and return
		returnStmt := &ast.ExprStmt{
			X: &ast.CallExpr{
				Fun: &ast.SelectorExpr{
					X:   ast.NewIdent("trace"),
					Sel: ast.NewIdent("Return"),
				},
				Args: []ast.Expr{
					&ast.BasicLit{Kind: token.STRING, Value: strconv.Quote(funcName)},
					&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(line)},
					ret.Results[0],
				},
			},
		}
		stmts = append(stmts, returnStmt, ret)
	} else {
		// Multiple return values - just trace nil for now
		returnStmt := &ast.ExprStmt{
			X: &ast.CallExpr{
				Fun: &ast.SelectorExpr{
					X:   ast.NewIdent("trace"),
					Sel: ast.NewIdent("Return"),
				},
				Args: []ast.Expr{
					&ast.BasicLit{Kind: token.STRING, Value: strconv.Quote(funcName)},
					&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(line)},
					ast.NewIdent("nil"),
				},
			},
		}
		stmts = append(stmts, returnStmt, ret)
	}

	return stmts
}

// createCallStatement creates a trace.Call statement
func (inst *Instrumenter) createCallStatement(funcName string, line int, paramNames []string) ast.Stmt {
	return &ast.ExprStmt{
		X: &ast.CallExpr{
			Fun: &ast.SelectorExpr{
				X:   ast.NewIdent("trace"),
				Sel: ast.NewIdent("Call"),
			},
			Args: []ast.Expr{
				&ast.BasicLit{Kind: token.STRING, Value: strconv.Quote(funcName)},
				&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(line)},
				inst.createLocalsMap(paramNames),
			},
		},
	}
}

// createLineStatement creates a trace.Line statement
func (inst *Instrumenter) createLineStatement(line int, varNames []string) ast.Stmt {
	return &ast.ExprStmt{
		X: &ast.CallExpr{
			Fun: &ast.SelectorExpr{
				X:   ast.NewIdent("trace"),
				Sel: ast.NewIdent("Line"),
			},
			Args: []ast.Expr{
				&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(line)},
				inst.createLocalsMap(varNames),
			},
		},
	}
}

// createLocalsMap creates a map[string]interface{} literal with the given variable names
func (inst *Instrumenter) createLocalsMap(varNames []string) ast.Expr {
	if len(varNames) == 0 {
		return &ast.CompositeLit{
			Type: &ast.MapType{
				Key:   ast.NewIdent("string"),
				Value: &ast.InterfaceType{Methods: &ast.FieldList{}},
			},
		}
	}

	elts := make([]ast.Expr, 0, len(varNames))
	seen := make(map[string]bool)

	for _, name := range varNames {
		if seen[name] {
			continue
		}
		seen[name] = true

		elts = append(elts, &ast.KeyValueExpr{
			Key:   &ast.BasicLit{Kind: token.STRING, Value: strconv.Quote(name)},
			Value: ast.NewIdent(name),
		})
	}

	return &ast.CompositeLit{
		Type: &ast.MapType{
			Key:   ast.NewIdent("string"),
			Value: &ast.InterfaceType{Methods: &ast.FieldList{}},
		},
		Elts: elts,
	}
}

// InstrumentSource is a convenience function that instruments source code
func InstrumentSource(source, moduleName string) (string, error) {
	inst := NewInstrumenter(moduleName)
	result, err := inst.Instrument(source)
	if err != nil {
		return "", err
	}

	// Add print statement at the end of main to output trace events
	if strings.Contains(result, "func main()") {
		// Find the last closing brace of main function and insert before it
		result = addTraceOutput(result)
	}

	return result, nil
}

// addTraceOutput adds the trace output statement before main returns
func addTraceOutput(source string) string {
	// Find main function and insert trace output before final closing brace
	lines := strings.Split(source, "\n")
	var result []string
	inMain := false
	mainBraceCount := 0

	for i, line := range lines {
		if strings.Contains(line, "func main()") {
			inMain = true
			mainBraceCount = 0
		}

		if inMain {
			mainBraceCount += strings.Count(line, "{") - strings.Count(line, "}")
			if mainBraceCount == 0 && strings.TrimSpace(line) == "}" {
				// Insert trace output before closing brace
				result = append(result, "\tfmt.Println(\"__TRACE_EVENTS__\")")
				result = append(result, "\tfmt.Println(trace.GetEventsJSON())")
				result = append(result, "\tfmt.Println(\"__TRACE_END__\")")
				inMain = false
			}
		}

		result = append(result, lines[i])
	}

	return strings.Join(result, "\n")
}
