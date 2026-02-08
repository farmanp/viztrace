package javaservice;

import com.github.javaparser.JavaParser;
import com.github.javaparser.ParseResult;
import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.NodeList;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.ConstructorDeclaration;
import com.github.javaparser.ast.body.Parameter;
import com.github.javaparser.ast.body.VariableDeclarator;
import com.github.javaparser.ast.expr.*;
import com.github.javaparser.ast.stmt.*;
import com.github.javaparser.ast.visitor.ModifierVisitor;
import com.github.javaparser.ast.visitor.Visitable;
import com.github.javaparser.ast.type.VoidType;

import java.util.*;

/**
 * Instrumenter - Transforms Java source code using JavaParser to insert tracing calls.
 *
 * This class uses the Visitor pattern to walk through the AST and:
 * 1. Insert Tracer.line() before each statement
 * 2. Insert Tracer.call() at method entry
 * 3. Wrap return statements to capture return values
 * 4. Add Tracer.outputEvents() at the end of main()
 */
public class Instrumenter {

    /**
     * Instrument Java source code with tracing calls.
     *
     * @param sourceCode Original Java source code
     * @return Instrumented source code with Tracer calls
     * @throws Exception If parsing fails
     */
    public static String instrument(String sourceCode) throws Exception {
        JavaParser parser = new JavaParser();
        ParseResult<CompilationUnit> result = parser.parse(sourceCode);

        if (!result.isSuccessful()) {
            throw new Exception("Failed to parse Java code: " +
                result.getProblems().stream()
                    .map(p -> p.getMessage())
                    .reduce((a, b) -> a + "; " + b)
                    .orElse("Unknown error"));
        }

        CompilationUnit cu = result.getResult().orElseThrow(() ->
            new Exception("No compilation unit found"));

        // Apply instrumentation visitor
        InstrumentationVisitor visitor = new InstrumentationVisitor();
        cu.accept(visitor, null);

        // Add import for Tracer at the top
        // Since Tracer will be in the same package (default), no import needed
        // But we need to ensure Tracer class is available at compile time

        return cu.toString();
    }

    /**
     * Visitor that modifies the AST to insert tracing calls.
     */
    private static class InstrumentationVisitor extends ModifierVisitor<Void> {

        private String currentMethodName = null;
        private Deque<Set<String>> scopeVariables = new ArrayDeque<>();

        public InstrumentationVisitor() {
            scopeVariables.push(new LinkedHashSet<>());
        }

        @Override
        public Visitable visit(MethodDeclaration method, Void arg) {
            String previousMethod = currentMethodName;
            currentMethodName = method.getNameAsString();
            scopeVariables.push(new LinkedHashSet<>());

            // Add parameters to scope
            for (Parameter param : method.getParameters()) {
                scopeVariables.peek().add(param.getNameAsString());
            }

            // Process the method body
            method.getBody().ifPresent(body -> {
                int methodLine = method.getBegin().map(p -> p.line).orElse(1);

                // Create call trace statement
                Statement callTrace = createCallTraceStatement(currentMethodName, methodLine, method.getParameters());

                // Insert at the beginning of the method
                if (!body.getStatements().isEmpty()) {
                    body.getStatements().addFirst(callTrace);
                } else {
                    body.getStatements().add(callTrace);
                }

                // If this is main method, add outputEvents at the end
                if (method.getNameAsString().equals("main") && method.isStatic()) {
                    body.getStatements().add(createOutputEventsStatement());
                }
            });

            Visitable result = super.visit(method, arg);

            scopeVariables.pop();
            currentMethodName = previousMethod;

            return result;
        }

        @Override
        public Visitable visit(ConstructorDeclaration constructor, Void arg) {
            String previousMethod = currentMethodName;
            currentMethodName = constructor.getNameAsString() + "<init>";
            scopeVariables.push(new LinkedHashSet<>());

            // Add parameters to scope
            for (Parameter param : constructor.getParameters()) {
                scopeVariables.peek().add(param.getNameAsString());
            }

            BlockStmt body = constructor.getBody();
            int constructorLine = constructor.getBegin().map(p -> p.line).orElse(1);

            // Find if first statement is super() or this() call
            int insertIndex = 0;
            if (!body.getStatements().isEmpty()) {
                Statement firstStmt = body.getStatement(0);
                if (firstStmt instanceof ExplicitConstructorInvocationStmt) {
                    insertIndex = 1;
                }
            }

            // Create call trace statement
            Statement callTrace = createCallTraceStatement(currentMethodName, constructorLine, constructor.getParameters());
            body.getStatements().add(insertIndex, callTrace);

            Visitable result = super.visit(constructor, arg);

            scopeVariables.pop();
            currentMethodName = previousMethod;

            return result;
        }

        @Override
        public Visitable visit(BlockStmt block, Void arg) {
            NodeList<Statement> newStatements = new NodeList<>();

            for (Statement stmt : block.getStatements()) {
                // Get line number before processing
                int line = stmt.getBegin().map(p -> p.line).orElse(1);

                // Track variables declared in this statement
                if (stmt instanceof ExpressionStmt) {
                    Expression expr = ((ExpressionStmt) stmt).getExpression();
                    if (expr instanceof VariableDeclarationExpr) {
                        for (VariableDeclarator var : ((VariableDeclarationExpr) expr).getVariables()) {
                            scopeVariables.peek().add(var.getNameAsString());
                        }
                    } else if (expr instanceof AssignExpr) {
                        AssignExpr assign = (AssignExpr) expr;
                        if (assign.getTarget() instanceof NameExpr) {
                            scopeVariables.peek().add(((NameExpr) assign.getTarget()).getNameAsString());
                        }
                    }
                }

                // Skip instrumentation for our own tracer calls
                if (isTracerCall(stmt)) {
                    newStatements.add(stmt);
                    continue;
                }

                // Skip constructor invocation (super() or this())
                if (stmt instanceof ExplicitConstructorInvocationStmt) {
                    newStatements.add(stmt);
                    continue;
                }

                // Add line trace before the statement
                Statement lineTrace = createLineTraceStatement(line);
                newStatements.add(lineTrace);

                // Process the statement (may transform return statements)
                Statement processedStmt = (Statement) stmt.accept(this, arg);
                if (processedStmt != null) {
                    newStatements.add(processedStmt);
                }
            }

            block.setStatements(newStatements);
            return block;
        }

        @Override
        public Visitable visit(ForStmt forStmt, Void arg) {
            // Process the body
            forStmt.getBody().accept(this, arg);
            return forStmt;
        }

        @Override
        public Visitable visit(ForEachStmt forEachStmt, Void arg) {
            // Add loop variable to scope
            scopeVariables.peek().add(forEachStmt.getVariable().getVariables().get(0).getNameAsString());
            // Process the body
            forEachStmt.getBody().accept(this, arg);
            return forEachStmt;
        }

        @Override
        public Visitable visit(WhileStmt whileStmt, Void arg) {
            // Process the body
            whileStmt.getBody().accept(this, arg);
            return whileStmt;
        }

        @Override
        public Visitable visit(DoStmt doStmt, Void arg) {
            // Process the body
            doStmt.getBody().accept(this, arg);
            return doStmt;
        }

        @Override
        public Visitable visit(IfStmt ifStmt, Void arg) {
            // Process then branch
            ifStmt.getThenStmt().accept(this, arg);
            // Process else branch if present
            ifStmt.getElseStmt().ifPresent(s -> s.accept(this, arg));
            return ifStmt;
        }

        @Override
        public Visitable visit(TryStmt tryStmt, Void arg) {
            // Process try block
            tryStmt.getTryBlock().accept(this, arg);
            // Process catch clauses
            for (CatchClause cc : tryStmt.getCatchClauses()) {
                cc.getBody().accept(this, arg);
            }
            // Process finally block
            tryStmt.getFinallyBlock().ifPresent(b -> b.accept(this, arg));
            return tryStmt;
        }

        @Override
        public Visitable visit(SwitchStmt switchStmt, Void arg) {
            for (SwitchEntry entry : switchStmt.getEntries()) {
                // Process statements in each case
                NodeList<Statement> stmts = entry.getStatements();
                if (!stmts.isEmpty()) {
                    // Wrap in a block and process
                    BlockStmt block = new BlockStmt(stmts);
                    block.accept(this, arg);
                    entry.setStatements(block.getStatements());
                }
            }
            return switchStmt;
        }

        @Override
        public Visitable visit(ReturnStmt returnStmt, Void arg) {
            if (currentMethodName == null) {
                return returnStmt;
            }

            int line = returnStmt.getBegin().map(p -> p.line).orElse(1);

            // Wrap return value to capture it
            if (returnStmt.getExpression().isPresent()) {
                Expression returnExpr = returnStmt.getExpression().get();

                // Create: Tracer.returnValue("methodName", line, Tracer.toJsonValue(expr))
                MethodCallExpr toJsonCall = new MethodCallExpr(
                    new NameExpr("javaservice.Tracer"),
                    "toJsonValue"
                );
                toJsonCall.addArgument(returnExpr.clone());

                MethodCallExpr returnTraceCall = new MethodCallExpr(
                    new NameExpr("javaservice.Tracer"),
                    "returnValue"
                );
                returnTraceCall.addArgument(new StringLiteralExpr(currentMethodName));
                returnTraceCall.addArgument(new IntegerLiteralExpr(String.valueOf(line)));
                returnTraceCall.addArgument(toJsonCall);

                // Create a block that traces and returns
                // We need to handle this carefully to avoid evaluating the expression twice
                // Solution: store in temp variable if complex
                BlockStmt block = new BlockStmt();
                String tempVar = "__returnValue__";

                // Determine return type - for simplicity, use Object and cast
                // Actually, we'll create: { var __rv = expr; Tracer.returnValue(..., toJsonValue(__rv)); return __rv; }
                VariableDeclarationExpr varDecl = new VariableDeclarationExpr(
                    new VariableDeclarator(
                        new com.github.javaparser.ast.type.VarType(),
                        tempVar,
                        returnExpr.clone()
                    )
                );
                block.addStatement(new ExpressionStmt(varDecl));

                MethodCallExpr toJsonCall2 = new MethodCallExpr(
                    new NameExpr("javaservice.Tracer"),
                    "toJsonValue"
                );
                toJsonCall2.addArgument(new NameExpr(tempVar));

                MethodCallExpr returnTraceCall2 = new MethodCallExpr(
                    new NameExpr("javaservice.Tracer"),
                    "returnValue"
                );
                returnTraceCall2.addArgument(new StringLiteralExpr(currentMethodName));
                returnTraceCall2.addArgument(new IntegerLiteralExpr(String.valueOf(line)));
                returnTraceCall2.addArgument(toJsonCall2);
                block.addStatement(new ExpressionStmt(returnTraceCall2));

                ReturnStmt newReturn = new ReturnStmt(new NameExpr(tempVar));
                block.addStatement(newReturn);

                // Return the block instead of the single return statement
                return block;
            } else {
                // void return - just add trace before
                MethodCallExpr returnTraceCall = new MethodCallExpr(
                    new NameExpr("javaservice.Tracer"),
                    "returnValue"
                );
                returnTraceCall.addArgument(new StringLiteralExpr(currentMethodName));
                returnTraceCall.addArgument(new IntegerLiteralExpr(String.valueOf(line)));
                returnTraceCall.addArgument(new StringLiteralExpr("void"));

                BlockStmt block = new BlockStmt();
                block.addStatement(new ExpressionStmt(returnTraceCall));
                block.addStatement(returnStmt);

                return block;
            }
        }

        /**
         * Check if a statement is a Tracer call (to avoid double-instrumentation).
         */
        private boolean isTracerCall(Statement stmt) {
            if (stmt instanceof ExpressionStmt) {
                Expression expr = ((ExpressionStmt) stmt).getExpression();
                if (expr instanceof MethodCallExpr) {
                    MethodCallExpr call = (MethodCallExpr) expr;
                    if (call.getScope().isPresent()) {
                        String scope = call.getScope().get().toString();
                        return scope.contains("Tracer") || scope.contains("javaservice.Tracer");
                    }
                }
            }
            return false;
        }

        /**
         * Create a Tracer.line() call statement.
         */
        private Statement createLineTraceStatement(int line) {
            MethodCallExpr lineCall = new MethodCallExpr(
                new NameExpr("javaservice.Tracer"),
                "line"
            );
            lineCall.addArgument(new IntegerLiteralExpr(String.valueOf(line)));
            lineCall.addArgument(createLocalsBuilderCall());

            return new ExpressionStmt(lineCall);
        }

        /**
         * Create a Tracer.call() call statement for method entry.
         */
        private Statement createCallTraceStatement(String methodName, int line, NodeList<Parameter> params) {
            MethodCallExpr callExpr = new MethodCallExpr(
                new NameExpr("javaservice.Tracer"),
                "call"
            );
            callExpr.addArgument(new StringLiteralExpr(methodName));
            callExpr.addArgument(new IntegerLiteralExpr(String.valueOf(line)));

            // Build locals from parameters
            MethodCallExpr buildLocals = new MethodCallExpr(
                new NameExpr("javaservice.Tracer"),
                "buildLocals"
            );
            for (Parameter param : params) {
                buildLocals.addArgument(new StringLiteralExpr(param.getNameAsString()));
                buildLocals.addArgument(new NameExpr(param.getNameAsString()));
            }

            callExpr.addArgument(buildLocals);

            return new ExpressionStmt(callExpr);
        }

        /**
         * Create Tracer.outputEvents() call statement.
         */
        private Statement createOutputEventsStatement() {
            MethodCallExpr outputCall = new MethodCallExpr(
                new NameExpr("javaservice.Tracer"),
                "outputEvents"
            );
            return new ExpressionStmt(outputCall);
        }

        /**
         * Create a Tracer.buildLocals() call with current scope variables.
         */
        private Expression createLocalsBuilderCall() {
            MethodCallExpr buildLocals = new MethodCallExpr(
                new NameExpr("javaservice.Tracer"),
                "buildLocals"
            );

            // Add all variables from all scopes
            for (Set<String> scope : scopeVariables) {
                for (String varName : scope) {
                    buildLocals.addArgument(new StringLiteralExpr(varName));
                    buildLocals.addArgument(new NameExpr(varName));
                }
            }

            return buildLocals;
        }
    }

    /**
     * Main method for testing.
     */
    public static void main(String[] args) throws Exception {
        String testCode = """
            public class Test {
                public static int add(int a, int b) {
                    int sum = a + b;
                    return sum;
                }

                public static void main(String[] args) {
                    int result = add(2, 3);
                    System.out.println(result);
                }
            }
            """;

        String instrumented = instrument(testCode);
        System.out.println(instrumented);
    }
}
