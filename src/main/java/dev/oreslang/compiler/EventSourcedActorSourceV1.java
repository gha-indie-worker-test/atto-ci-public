package dev.oreslang.compiler;

import dev.oreslang.ast.Ast;
import dev.oreslang.parser.Lexer;
import dev.oreslang.parser.Token;
import dev.oreslang.runtime.persistence.EventSourcedProgramV1;
import java.io.IOException;
import java.net.URISyntaxException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import javax.tools.ToolProvider;

/**
 * Compiles one event-sourced durable actor to a class file:
 *
 * <pre>
 * define durable actor NAME implements EventSourced&lt;int, int, int&gt; as
 *   state { let int FIELD = LITERAL; }
 *   pure decide(int state, int command): Result&lt;Array&lt;int&gt;, string&gt; { ... }
 *   pure apply_event(int state, int event): int { ... }
 * end
 * </pre>
 *
 * The ordinary checker types both functions. The lowering then admits only
 * parameters, const locals, if, return, checked int arithmetic, comparisons and
 * boolean operators. It has no calls, so neither function can perform an effect.
 * Everything else is rejected; nothing falls back to an interpreter.
 */
public final class EventSourcedActorSourceV1 {
    public static final String CLASS_NAME = "AttoEventSourcedActorV1";
    /** Change this if the same generated code would ever compute a different state. */
    private static final String REPLAY_VERSION = "atto-replay-v1";
    private static final int MAX_SOURCE = 16384;
    private static final int MAX_NAME = 48;
    private static final int MAX_EVENTS = 256;
    private static final int MAX_NESTING = 64;

    private EventSourcedActorSourceV1() {}

    private enum Type { INT, BOOL }
    /** The constant is null unless the value is an int known at compile time. */
    private record Local(Type type, Long constant) {}
    private record Method(String name, int from, int to) {}
    private record Actor(String name, String field, long initial, List<Method> methods) {}

    private static IllegalArgumentException deny(String why) {
        return new IllegalArgumentException("E_EVENT_SOURCED_ACTOR: " + why);
    }

    /** Checks the source and writes the class file into a folder. */
    public static Path compile(String source, Path folder) throws IOException {
        String java = emitJava(source);
        var javac = ToolProvider.getSystemJavaCompiler();
        if (javac == null) throw deny("a full JDK with javac is required at build time");
        Files.createDirectories(folder);
        Path file = folder.resolve(CLASS_NAME + ".java");
        Files.writeString(file, java, StandardCharsets.UTF_8);
        String runtime;
        try {
            runtime = Path.of(EventSourcedProgramV1.class.getProtectionDomain()
                .getCodeSource().getLocation().toURI()).toString();
        } catch (URISyntaxException error) { throw new IOException(error); }
        var diagnostics = new java.io.ByteArrayOutputStream();
        int exit = javac.run(null, diagnostics, diagnostics, "-g:none", "-proc:none",
            "-cp", runtime, "-d", folder.toString(), file.toString());
        if (exit != 0) throw deny("generated code failed verification: "
            + diagnostics.toString(StandardCharsets.UTF_8));
        return folder.resolve(CLASS_NAME + ".class");
    }

    /** Loads a class file that compile() wrote earlier. The folder must be trusted. */
    public static EventSourcedProgramV1 load(Path folder) throws ReflectiveOperationException, IOException {
        // The loader stays open because the program is used for the owner's lifetime.
        var loader = new URLClassLoader(new URL[] {folder.toUri().toURL()},
            EventSourcedActorSourceV1.class.getClassLoader());
        return (EventSourcedProgramV1) loader.loadClass(CLASS_NAME).getDeclaredConstructor().newInstance();
    }

    public static String emitJava(String source) {
        Objects.requireNonNull(source);
        if (source.length() > MAX_SOURCE) throw deny("source is larger than " + MAX_SOURCE + " characters");
        Actor actor = new Reader(source).actor();
        Ast.FunctionDecl decide = null, apply = null;
        for (Method method : actor.methods()) {
            Ast.FunctionDecl checked = check(source, method);
            if (method.name().equals("decide")) decide = checked;
            else apply = checked;
        }
        String fold = "(long %s, long %s) {\n%s    }".formatted(
            parameter(apply, 0), parameter(apply, 1), new Lowering(apply, false).body());
        return """
            import dev.oreslang.runtime.persistence.EventSourcedProgramV1;
            public final class %s implements EventSourcedProgramV1 {
                public String stateSlot() { return "%s"; }
                public long initialState() { return %dL; }
                public byte[] replayRules() { return java.util.HexFormat.of().parseHex("%s"); }
                public Decision decide(long %s, long %s) {
            %s    }
                public long applyEvent%s
            }
            """.formatted(CLASS_NAME, actor.name() + "." + actor.field(), actor.initial(),
                sha256(REPLAY_VERSION + "\n" + actor.initial() + "\n" + fold),
                parameter(decide, 0), parameter(decide, 1), new Lowering(decide, true).body(), fold);
    }

    private static String sha256(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) { throw new IllegalStateException(error); }
    }

    private static String local(String name) { return "v_" + name; }
    private static String parameter(Ast.FunctionDecl function, int index) {
        return local(function.parameters().get(index).name());
    }

    /** Runs the ordinary checker on one method as a free function, at its original lines. */
    private static Ast.FunctionDecl check(String source, Method method) {
        String lines = "\n".repeat((int) source.substring(0, method.from()).chars().filter(c -> c == '\n').count());
        Ast.Program program = OresCompiler.parseAndTypeCheckStrictAtto(
            lines + "fnc " + source.substring(method.from(), method.to()) + "\n");
        if (program.modules().size() != 1 || program.modules().get(0).declarations().size() != 1
                || !(program.modules().get(0).declarations().get(0) instanceof Ast.FunctionDecl function)
                || !function.name().equals(method.name()))
            throw deny(method.name() + " must be one ordinary method");
        Ast.TypeRef integer = Ast.TypeRef.simple("int");
        Ast.TypeRef result = method.name().equals("decide")
            ? new Ast.TypeRef("Result", List.of(new Ast.TypeRef("Array", List.of(integer), false),
                Ast.TypeRef.simple("string")), false)
            : integer;
        if (function.async() || function.suspends() || function.generator() || !function.annotations().isEmpty()
                || !function.genericParameters().isEmpty() || function.parameters().size() != 2
                || !function.parameters().stream().allMatch(p -> p.equals(new Ast.Param(integer, p.name())))
                || !function.returnType().equals(result))
            throw deny(method.name().equals("decide")
                ? "expected decide(int state, int command): Result<Array<int>, string>"
                : "expected apply_event(int state, int event): int");
        return function;
    }

    /** Reads the actor's outline. Method bodies are left to the ordinary parser. */
    private static final class Reader {
        private final String source;
        private final List<Token> tokens;
        private final int[] lineStarts;
        private int next;

        Reader(String source) {
            this.source = source;
            this.tokens = new Lexer(source).scan();
            List<Integer> starts = new ArrayList<>(List.of(0));
            for (int i = 0; i < source.length(); i++) if (source.charAt(i) == '\n') starts.add(i + 1);
            lineStarts = starts.stream().mapToInt(Integer::intValue).toArray();
        }

        private Token peek() { return tokens.get(Math.min(next, tokens.size() - 1)); }
        private int offset(Token token) { return lineStarts[token.line() - 1] + token.column() - 1; }
        private IllegalArgumentException unexpected(String wanted) {
            Token t = peek();
            return deny("at " + t.line() + ":" + t.column() + ": expected " + wanted);
        }
        private boolean at(String word) {
            Token t = peek();
            return t.type() != Token.Type.STRING && t.type() != Token.Type.TEMPLATE_LITERAL
                && t.type() != Token.Type.SYMBOL_LITERAL && t.lexeme().equals(word);
        }
        private boolean accept(String word) {
            if (!at(word)) return false;
            next++;
            return true;
        }
        private void expect(String... words) {
            for (String word : words) if (!accept(word)) throw unexpected("'" + word + "'");
        }
        private String name() {
            Token t = peek();
            if (t.type() != Token.Type.IDENT || !t.lexeme().matches("[A-Za-z_][A-Za-z0-9_]*")
                    || t.lexeme().length() > MAX_NAME)
                throw unexpected("a name of at most " + MAX_NAME + " characters");
            next++;
            return t.lexeme();
        }

        Actor actor() {
            expect("define");
            accept("pub");
            expect("durable", "actor");
            String name = name();
            expect("implements", "EventSourced", "<", "int", ",", "int", ",", "int", ">", "as");
            expect("state", "{", "let", "int");
            String field = name();
            if (!accept("=")) expect(":");
            boolean negative = accept("-");
            if (peek().type() != Token.Type.INT) throw unexpected("an int literal");
            long initial;
            try { initial = Long.parseLong((negative ? "-" : "") + peek().lexeme().replace("_", "")); }
            catch (NumberFormatException error) { throw unexpected("an int literal in range"); }
            next++;
            accept(";");
            expect("}");
            List<Method> methods = new ArrayList<>();
            while (!accept("end")) methods.add(method(methods));
            if (peek().type() != Token.Type.EOF) throw unexpected("the end of the file");
            if (methods.size() != 2) throw deny(name + " must define both decide and apply_event");
            return new Actor(name, field, initial, methods);
        }

        private Method method(List<Method> earlier) {
            accept("pure");
            int from = offset(peek());
            String name = at("decide") || at("apply_event") ? name() : "";
            if (name.isEmpty()) throw unexpected("decide, apply_event or 'end'");
            if (earlier.stream().anyMatch(m -> m.name().equals(name))) throw deny("duplicate method " + name);
            while (!at("{")) {
                if (peek().type() == Token.Type.EOF || at("end")) throw unexpected("a method body in braces");
                next++;
            }
            int depth = 0;
            do {
                if (peek().type() == Token.Type.EOF) throw unexpected("'}'");
                if (peek().type() == Token.Type.LBRACE) depth++;
                if (peek().type() == Token.Type.RBRACE) depth--;
                next++;
            } while (depth > 0);
            return new Method(name, from, offset(tokens.get(next - 1)) + 1);
        }
    }

    /** Turns one checked function into Java that uses only longs and booleans. */
    private static final class Lowering {
        private final Ast.FunctionDecl function;
        private final boolean decides;
        private final StringBuilder out = new StringBuilder();
        private int nesting;

        Lowering(Ast.FunctionDecl function, boolean decides) {
            this.function = function;
            this.decides = decides;
        }

        private IllegalArgumentException refuse(String why) { return deny(function.name() + ": " + why); }

        String body() {
            Map<String, Local> locals = new HashMap<>();
            for (Ast.Param parameter : function.parameters()) locals.put(parameter.name(), new Local(Type.INT, null));
            if (locals.size() != 2) throw refuse("parameter names must differ");
            if (!block(function.body(), locals)) throw refuse("every path must return a value");
            return out.toString();
        }

        /** Returns true when the block always returns. */
        private boolean block(List<Ast.Stmt> statements, Map<String, Local> outer) {
            if (++nesting > MAX_NESTING) throw refuse("nested too deeply");
            Map<String, Local> locals = new HashMap<>(outer);
            boolean returned = false;
            for (Ast.Stmt statement : statements) {
                if (returned) throw refuse("code after a return can never run");
                returned = statement(statement, locals);
            }
            nesting--;
            return returned;
        }

        private boolean statement(Ast.Stmt statement, Map<String, Local> locals) {
            if (statement instanceof Ast.ReturnStmt result) {
                out.append("return ").append(decides ? decision(result.value(), locals)
                    : value(result.value(), Type.INT, locals)).append(";\n");
                return true;
            }
            if (statement instanceof Ast.BindingStmt binding && binding.kind() == Ast.BindingKind.CONST
                    && binding.initializer() != null) {
                Type type = type(binding.initializer(), locals);
                if (binding.declaredType() != null
                        && !binding.declaredType().equals(Ast.TypeRef.simple(type == Type.INT ? "int" : "bool")))
                    throw refuse("local '" + binding.name() + "' must be int or bool");
                out.append(type == Type.INT ? "final long " : "final boolean ").append(local(binding.name()))
                    .append(" = ").append(value(binding.initializer(), type, locals)).append(";\n");
                if (locals.put(binding.name(), new Local(type, constant(binding.initializer(), locals))) != null)
                    throw refuse("local '" + binding.name() + "' hides another name");
                return false;
            }
            if (statement instanceof Ast.IfStmt choice) {
                boolean all = !choice.elseBody().isEmpty();
                String keyword = "if (";
                for (Ast.IfBranch branch : choice.branches()) {
                    out.append(keyword).append(value(branch.condition(), Type.BOOL, locals)).append(") {\n");
                    all &= block(branch.body(), locals);
                    out.append("}");
                    keyword = " else if (";
                }
                if (!choice.elseBody().isEmpty()) {
                    out.append(" else {\n");
                    all &= block(choice.elseBody(), locals);
                    out.append("}");
                }
                out.append("\n");
                return all;
            }
            throw refuse("only const, if and return are supported, not " + statement.getClass().getSimpleName());
        }

        private String decision(Ast.Expr expression, Map<String, Local> locals) {
            if (expression instanceof Ast.CallExpr call && call.arguments().size() == 1
                    && call.callee() instanceof Ast.NameExpr callee) {
                Ast.Expr argument = call.arguments().get(0);
                if (callee.name().equals("Err") && argument instanceof Ast.LiteralExpr literal
                        && literal.value() instanceof String reason)
                    return "Decision.err(" + quote(reason) + ")";
                if (callee.name().equals("Ok") && argument instanceof Ast.ListExpr list) {
                    if (list.elements().size() > MAX_EVENTS) throw refuse("more than " + MAX_EVENTS + " events");
                    StringBuilder events = new StringBuilder();
                    for (Ast.Expr event : list.elements())
                        events.append(events.isEmpty() ? "" : ", ").append(value(event, Type.INT, locals));
                    return "Decision.ok(new long[] {" + events + "})";
                }
            }
            throw refuse("return Ok([event, ...]) or Err(\"reason\")");
        }

        private Type type(Ast.Expr expression, Map<String, Local> locals) {
            if (expression instanceof Ast.LiteralExpr literal) {
                if (literal.value() instanceof Boolean) return Type.BOOL;
                if (literal.value() instanceof Integer || literal.value() instanceof Long) return Type.INT;
            }
            if (expression instanceof Ast.NameExpr name && locals.containsKey(name.name())) return locals.get(name.name()).type();
            if (expression instanceof Ast.UnaryExpr unary) return unary.operator().equals("!") ? Type.BOOL : Type.INT;
            if (expression instanceof Ast.BinaryExpr binary)
                return switch (binary.operator()) { case "+", "-", "*" -> Type.INT; default -> Type.BOOL; };
            throw refuse("unsupported value " + expression.getClass().getSimpleName());
        }

        private String value(Ast.Expr expression, Type wanted, Map<String, Local> locals) {
            if (++nesting > MAX_NESTING) throw refuse("nested too deeply");
            if (type(expression, locals) != wanted) throw refuse("expected " + (wanted == Type.INT ? "int" : "bool"));
            String result;
            if (expression instanceof Ast.LiteralExpr literal)
                result = wanted == Type.BOOL ? literal.value().toString() : ((Number) literal.value()).longValue() + "L";
            else if (expression instanceof Ast.NameExpr name) result = local(name.name());
            else if (expression instanceof Ast.UnaryExpr unary) {
                String operand = value(unary.operand(), wanted, locals);
                result = switch (unary.operator()) {
                    case "!" -> "(!" + operand + ")";
                    case "-" -> "Math.negateExact(" + operand + ")";
                    default -> throw refuse("operator '" + unary.operator() + "' is not supported");
                };
            } else {
                Ast.BinaryExpr binary = (Ast.BinaryExpr) expression;
                String operator = binary.valueOperator();
                Type operands = switch (operator) {
                    case "+", "-", "*", "<", "<=", ">", ">=" -> Type.INT;
                    case "&&", "||" -> Type.BOOL;
                    case "eq", "neq" -> type(binary.left(), locals);
                    default -> throw refuse("operator '" + operator + "' is not supported");
                };
                String left = value(binary.left(), operands, locals), right = value(binary.right(), operands, locals);
                result = switch (operator) {
                    case "+" -> "Math.addExact(" + left + ", " + right + ")";
                    case "-" -> "Math.subtractExact(" + left + ", " + right + ")";
                    case "*" -> "Math.multiplyExact(" + left + ", " + right + ")";
                    case "eq" -> "(" + left + " == " + right + ")";
                    case "neq" -> "(" + left + " != " + right + ")";
                    default -> "(" + left + " " + operator + " " + right + ")";
                };
            }
            constant(expression, locals);
            nesting--;
            return result;
        }

        /** Rejects a constant that overflows. Other overflow is found when the actor runs. */
        private Long constant(Ast.Expr expression, Map<String, Local> locals) {
            try {
                if (expression instanceof Ast.LiteralExpr literal && !(literal.value() instanceof Boolean))
                    return ((Number) literal.value()).longValue();
                if (expression instanceof Ast.NameExpr name) return locals.get(name.name()).constant();
                if (expression instanceof Ast.UnaryExpr unary && unary.operator().equals("-")) {
                    Long operand = constant(unary.operand(), locals);
                    return operand == null ? null : (Long) Math.negateExact(operand);
                }
                if (expression instanceof Ast.BinaryExpr binary && type(binary, locals) == Type.INT) {
                    Long left = constant(binary.left(), locals), right = constant(binary.right(), locals);
                    if (left == null || right == null) return null;
                    return switch (binary.operator()) {
                        case "+" -> Math.addExact(left, right);
                        case "-" -> Math.subtractExact(left, right);
                        default -> Math.multiplyExact(left, right);
                    };
                }
                return null;
            } catch (ArithmeticException overflow) {
                throw new IllegalArgumentException("E_CONST_OVERFLOW: " + function.name(), overflow);
            }
        }

        private static String quote(String text) {
            StringBuilder quoted = new StringBuilder("\"");
            for (char c : text.toCharArray()) {
                if (c == '"' || c == '\\') quoted.append('\\').append(c);
                // Octal, because javac reads a Unicode escape for a line break as a real one.
                else if (c < 32) quoted.append("\\%03o".formatted((int) c));
                else if (c >= 32 && c < 127) quoted.append(c);
                else quoted.append("\\u%04x".formatted((int) c));
            }
            return quoted.append('"').toString();
        }
    }
}
