package dev.oreslang.ast;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * One {@code upgrade from (...)} or {@code downgrade to (...)} block of an actor
 * (atto-spec proposals/actor-upgrade-from-syntax-v1.md): how to build one
 * version's state from another's.
 *
 * <p>Each assignment is a hidden static function of the actor whose parameters
 * are the fields being read, so the ordinary type checker checks it. Its body is
 * restricted to constants, arithmetic and those fields, so it cannot have an
 * effect. The runtime calls it with the old values ({@link #function}).</p>
 *
 * @param header   the other version's fields, in source order
 * @param computed fields the block assigns, in source order
 * @param dropped  fields the block discards with {@code drop!}
 */
public record ActorMigration(int index, boolean reverse, List<Field> header,
                             List<String> computed, List<String> dropped) {
    private static final String FUNCTION = "$migration_";
    private static final Set<String> PURE_INTEGER =
            Set.of("div_trunc", "rem", "mod", "bitXor", "bitAnd", "bitOr");
    private static final Set<String> PURE_BINARY = Set.of("+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", ">>>",
            "eq", "neq", "==", "!=", "<", "<=", ">", ">=", "and", "or", "&&", "||", "xor");

    /** A state field. {@code type} is {@code int}, {@code bool} or {@code String}. */
    public record Field(String name, String type) { }

    /** {@code target.field = value;} */
    public record Assignment(String field, Ast.Expr value) { }

    public ActorMigration {
        header = List.copyOf(header);
        computed = List.copyOf(computed);
        dropped = List.copyOf(dropped);
    }

    public String title() { return title(reverse); }

    public static String title(boolean reverse) { return reverse ? "downgrade to" : "upgrade from"; }

    /** Name of the hidden function that computes {@code field}. */
    public String function(String field) { return FUNCTION + index + "_" + field; }

    /** What a hidden function stands for in a diagnostic, or null for any other method. */
    public static String describe(String method) {
        return method.startsWith(FUNCTION)
                ? "migration of actor field '" + method.substring(method.indexOf('_', FUNCTION.length()) + 1) + "'" : null;
    }

    /** Whether the header names exactly these fields with these types. */
    public boolean names(Map<String, String> schema) { return schema(header).equals(schema); }

    public static Map<String, String> schema(List<Field> fields) {
        Map<String, String> schema = new LinkedHashMap<>();
        for (Field field : fields) schema.put(field.name(), field.type());
        return schema;
    }

    /** The canonical name of a state field type, or null if state cannot be migrated from or to it. */
    public static String fieldType(Ast.TypeRef type) {
        if (type == null || !type.arguments().isEmpty()) return null;
        return switch (type.name()) {
            case "int" -> "int";
            case "bool", "boolean" -> "bool";
            case "String", "string" -> "String";
            default -> null;
        };
    }

    private static IllegalArgumentException impure() {
        return new IllegalArgumentException("E_UPGRADE_MIGRATE_IMPURE: a migration block may only use constants, "
                + "arithmetic and the fields it is given, not calls or the new state");
    }

    /**
     * Rewrites {@code from.field} to a parameter and refuses every form that is
     * not plain arithmetic: no call can be checked for effects here.
     */
    public static Ast.Expr pure(Ast.Expr expr, String from, Set<String> source,
                                List<String> dropped, Set<String> read) {
        return switch (expr) {
            case Ast.LiteralExpr literal -> literal;
            case Ast.MemberExpr member when member.receiver() instanceof Ast.NameExpr owner
                    && owner.name().equals(from) -> {
                String field = member.member();
                if (!source.contains(field)) throw new IllegalArgumentException("unknown actor field '" + field + "'");
                if (dropped.contains(field)) {
                    throw new IllegalArgumentException(
                            "E_UPGRADE_STATE_DUPLICATED: field '" + field + "' is read after drop!");
                }
                read.add(field);
                yield new Ast.NameExpr(parameter(field));
            }
            case Ast.MemberExpr member when member.receiver() instanceof Ast.NameExpr owner
                    && owner.name().equals("self") ->
                    throw new IllegalArgumentException("actor state guard may not use self");
            case Ast.UnaryExpr unary when Set.of("-", "+", "!", "not", "~").contains(unary.operator()) ->
                    new Ast.UnaryExpr(unary.operator(), pure(unary.operand(), from, source, dropped, read));
            case Ast.BinaryExpr binary when PURE_BINARY.contains(binary.operator()) ->
                    new Ast.BinaryExpr(binary.operator(), pure(binary.left(), from, source, dropped, read),
                            pure(binary.right(), from, source, dropped, read));
            case Ast.ConditionalExpr choice -> new Ast.ConditionalExpr(
                    pure(choice.condition(), from, source, dropped, read),
                    pure(choice.whenTrue(), from, source, dropped, read),
                    pure(choice.whenFalse(), from, source, dropped, read));
            case Ast.CallExpr call when call.callee() instanceof Ast.MemberExpr member
                    && member.receiver() instanceof Ast.NameExpr owner && owner.name().equals("Integer")
                    && PURE_INTEGER.contains(member.member()) && !call.typeArgumentsPresent() -> {
                List<Ast.Expr> arguments = new ArrayList<>();
                for (Ast.Expr argument : call.arguments()) {
                    arguments.add(pure(argument, from, source, dropped, read));
                }
                yield new Ast.CallExpr(call.callee(), call.typeArguments(), false, arguments, call.origin());
            }
            default -> throw impure();
        };
    }

    private static String parameter(String field) { return "$old_" + field; }

    /** The hidden function for one assignment. {@code type} is the type of the field it builds. */
    public static Ast.MethodDecl function(String name, List<Field> source, String type, Ast.Expr value) {
        List<Ast.Param> parameters = new ArrayList<>();
        for (Field field : source) {
            parameters.add(new Ast.Param(new Ast.TypeRef(field.type(), List.of(), false), parameter(field.name())));
        }
        return new Ast.MethodDecl(name, Ast.Visibility.PRIVATE, true, false, false, false, null, List.of(),
                parameters, new Ast.TypeRef(type, List.of(), false), List.of(), List.of(new Ast.ReturnStmt(value)));
    }

    /** Nothing disappears unless the source says so: every field read from is carried, used or dropped. */
    public void requireDisposed(List<Field> own, Set<String> read, String from) {
        List<Field> source = reverse ? own : header;
        List<Field> target = reverse ? header : own;
        for (Field field : source) {
            boolean carried = target.contains(field) && !computed.contains(field.name());
            if (!carried && !read.contains(field.name()) && !dropped.contains(field.name())) {
                throw new IllegalArgumentException("E_UPGRADE_FIELD_UNDISPOSED: " + title() + ": field '"
                        + field.name() + "' is neither read nor carried; use it or write 'drop! "
                        + from + "." + field.name() + ";'");
            }
        }
    }

    /**
     * Every field built is assigned, carried, or starts from its literal.
     * {@code literals} are the fields whose literal {@code on_start} keeps.
     */
    public void requireSourced(List<Field> own, Set<String> literals) {
        List<Field> source = reverse ? own : header;
        for (Field field : reverse ? header : own) {
            boolean carried = source.contains(field) && !dropped.contains(field.name());
            if (!carried && !computed.contains(field.name()) && (reverse || !literals.contains(field.name()))) {
                throw new IllegalArgumentException("E_UPGRADE_FIELD_UNSOURCED: " + title() + ": field '"
                        + field.name() + "' is neither assigned nor carried");
            }
        }
    }

    /** The state fields of an actor before or after its sealed state is lowered; null if one cannot migrate. */
    public static List<Field> fields(List<Ast.FieldDecl> plain, List<Ast.ProtectedStateField> sealed) {
        List<Field> fields = new ArrayList<>();
        for (Ast.FieldDecl field : plain) {
            fields.add(new Field(SealedActorState.sourceName(field.name()), fieldType(field.type())));
        }
        for (Ast.ProtectedStateField field : sealed) fields.add(new Field(field.name(), fieldType(field.type())));
        return fields.stream().anyMatch(field -> field.type() == null) ? null : fields;
    }

    /** Whether a live actor can start this new field from its declaration. */
    public static boolean isLiteral(Ast.Expr initializer, String type) {
        Ast.Expr literal = initializer instanceof Ast.UnaryExpr unary && "-".equals(unary.operator())
                && "int".equals(type) ? unary.operand() : initializer;
        if (type == null || !(literal instanceof Ast.LiteralExpr value)) return false;
        return switch (type) {
            case "int" -> value.value() instanceof Long || value.value() instanceof Integer;
            case "bool" -> value.value() instanceof Boolean;
            case "String" -> value.value() instanceof String;
            default -> false;
        };
    }

    /** Fields with a literal that {@code on_start}, which an upgrade does not run, does not replace. */
    public static Set<String> literals(List<Ast.FieldDecl> plain, List<Ast.ProtectedStateField> sealed,
                                       List<Ast.MethodDecl> methods) {
        Set<String> literals = new LinkedHashSet<>();
        for (Ast.FieldDecl field : plain) {
            if (isLiteral(field.initializer(), fieldType(field.type()))) {
                literals.add(SealedActorState.sourceName(field.name()));
            }
        }
        for (Ast.ProtectedStateField field : sealed) {
            if (isLiteral(field.initializer(), fieldType(field.type()))) literals.add(field.name());
        }
        for (Ast.MethodDecl method : methods) {
            if (method.name().equals("on_start") && method.parameters().isEmpty()) {
                literals.removeAll(SealedActorState.assignedFields(method, methods));
            }
        }
        return literals;
    }

    /** No two blocks of one direction may name the same fields. */
    public static void requireDistinct(List<ActorMigration> blocks) {
        Set<String> seen = new HashSet<>();
        for (ActorMigration block : blocks) {
            if (!seen.add(block.title() + new java.util.TreeMap<>(schema(block.header())))) {
                throw new IllegalArgumentException(block.title() + ": two blocks name the same fields");
            }
        }
    }
}
