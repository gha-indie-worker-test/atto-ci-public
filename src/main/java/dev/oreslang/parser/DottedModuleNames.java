package dev.oreslang.parser;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static dev.oreslang.parser.Token.Type.*;

/**
 * Dotted module names such as {@code define module foo.bar.baz as ... end}.
 *
 * <p>atto-spec import-selectors-v1 sections 2 and 4: the name is one flat
 * logical name. {@code foo.bar.baz} is not nested in {@code foo.bar}, and no
 * prefix has to exist. Each declared or imported dotted path therefore becomes
 * one IDENT token, both in its header and where it qualifies a member. A file
 * without a dotted module keeps its exact token list.
 */
final class DottedModuleNames {
    /** Same limit as other qualified names in the Atto compilers. */
    static final int MAX_COMPONENTS = 8;

    private DottedModuleNames() { }

    /** The joined tokens, and the dotted paths that qualify a member in this file. */
    record Joined(List<Token> tokens, Set<String> paths) { }

    static Joined join(List<Token> tokens) {
        Set<String> dotted = new HashSet<>();
        Set<String> single = new HashSet<>();
        // Index of a header path's first token -> its component count.
        java.util.Map<Integer, Integer> heads = new java.util.HashMap<>();
        for (int i = 0; i + 1 < tokens.size(); i++) {
            if (tokens.get(i).type() != MODULE) continue;
            boolean imported = i > 0 && tokens.get(i - 1).type() == IMPORT;
            if (!imported && !declares(tokens, i)) continue;
            int at = i + 1;
            boolean group = imported && (type(tokens, at) == LBRACE || type(tokens, at) == LPAREN);
            if (group) at++;
            do {
                int count = components(tokens, at);
                if (count == 0) break;
                String path = path(tokens, at, count);
                int end = at + 2 * count - 1;
                if (count > 1) heads.put(at, count);
                // `import module a.b as x` binds only x.
                if (!(imported && type(tokens, end) == AS)) (count > 1 ? dotted : single).add(path);
                at = end + 1;
            } while (imported && type(tokens, at - 1) == COMMA);
        }
        if (heads.isEmpty()) return new Joined(tokens, Set.of());

        List<Token> joined = new ArrayList<>(tokens.size());
        Set<String> bare = new HashSet<>();
        List<Token> uses = new ArrayList<>();
        for (int i = 0; i < tokens.size(); i++) {
            Token token = tokens.get(i);
            if (startsScope(tokens, i)) {
                rejectAmbiguous(uses, bare);
                uses.clear();
                bare.clear();
            }
            if (token.type() == TEMPLATE_LITERAL) names(token.lexeme(), dotted, single, uses, bare);
            Integer head = heads.get(i);
            int count = head != null ? head : 0;
            boolean component = token.type() == IDENT && (i == 0 || tokens.get(i - 1).type() != DOT);
            if (count == 0 && component) {
                count = usedPath(tokens, i, dotted);
                if (count > 0) uses.add(token);
                else if (!single.contains(token.lexeme())) bare.add(token.lexeme());
            }
            if (count > 0) {
                joined.add(new Token(IDENT, path(tokens, i, count), token.line(), token.column()));
                i += 2 * count - 2;
            } else {
                joined.add(token);
            }
        }
        rejectAmbiguous(uses, bare);
        return new Joined(joined, Set.copyOf(dotted));
    }

    /**
     * Joins the tokens of one template interpolation. It has no module headers
     * of its own, so the enclosing file supplies the paths. {@link #join} has
     * already checked its names.
     */
    static List<Token> joinInterpolation(List<Token> tokens, Set<String> dotted) {
        if (dotted.isEmpty()) return tokens;
        List<Token> joined = new ArrayList<>(tokens.size());
        for (int i = 0; i < tokens.size(); i++) {
            Token token = tokens.get(i);
            int count = i > 0 && tokens.get(i - 1).type() == DOT ? 0 : usedPath(tokens, i, dotted);
            if (count == 0) {
                joined.add(token);
            } else {
                joined.add(new Token(IDENT, path(tokens, i, count), token.line(), token.column()));
                i += 2 * count - 2;
            }
        }
        return joined;
    }

    /** Collects the names inside a template's interpolations, which share the enclosing scope. */
    private static void names(String template, Set<String> dotted, Set<String> single,
                              List<Token> uses, Set<String> bare) {
        TemplateLiterals.lower(template, source -> {
            List<Token> tokens = new Lexer(source).scan();
            for (int i = 0; i < tokens.size(); i++) {
                Token token = tokens.get(i);
                if (token.type() == TEMPLATE_LITERAL) names(token.lexeme(), dotted, single, uses, bare);
                if (token.type() != IDENT || i > 0 && tokens.get(i - 1).type() == DOT) continue;
                if (usedPath(tokens, i, dotted) > 0) uses.add(token);
                else if (!single.contains(token.lexeme())) bare.add(token.lexeme());
            }
            return new dev.oreslang.ast.Ast.LiteralExpr("");
        });
    }

    /** {@code define module}, with visibility on either side of {@code define}. */
    private static boolean declares(List<Token> tokens, int module) {
        int at = module - 1;
        while (at >= 0 && (tokens.get(at).type() == PUB || tokens.get(at).type() == PRIVATE)) at--;
        return at >= 0 && tokens.get(at).type() == DEFINE;
    }

    /** The longest known path at {@code at} that is followed by a member. */
    private static int usedPath(List<Token> tokens, int at, Set<String> dotted) {
        int limit = Math.min(MAX_COMPONENTS, components(tokens, at));
        for (int count = limit; count > 1; count--) {
            if (type(tokens, at + 2 * count - 1) == DOT && dotted.contains(path(tokens, at, count))) return count;
        }
        return 0;
    }

    /**
     * A local, parameter or field named like the first component could also
     * own the path. Neither reading wins silently.
     */
    private static void rejectAmbiguous(List<Token> uses, Set<String> bare) {
        for (Token use : uses) {
            if (bare.contains(use.lexeme())) {
                throw new IllegalArgumentException("E_MODULE_PATH_AMBIGUOUS at " + use.line() + ":" + use.column()
                        + ": '" + use.lexeme() + "' starts a dotted module name and is also a name in this scope;"
                        + " rename it or import the module with 'as'");
            }
        }
    }

    /** Named callables and declarations bound the names that can shadow a path. */
    private static boolean startsScope(List<Token> tokens, int at) {
        Token token = tokens.get(at);
        if (token.type() == DEFINE || token.type() == CLASS) return true;
        boolean callable = token.type() == FNC || token.type() == ROUTINE
                || token.type() == IDENT && token.lexeme().equals("mtd");
        return callable && type(tokens, at + 1) == IDENT;
    }

    private static int components(List<Token> tokens, int at) {
        if (type(tokens, at) != IDENT) return 0;
        int count = 1;
        while (type(tokens, at + 2 * count - 1) == DOT && type(tokens, at + 2 * count) == IDENT) count++;
        return count;
    }

    private static String path(List<Token> tokens, int at, int count) {
        StringBuilder path = new StringBuilder(tokens.get(at).lexeme());
        for (int i = 1; i < count; i++) path.append('.').append(tokens.get(at + 2 * i).lexeme());
        return path.toString();
    }

    private static Token.Type type(List<Token> tokens, int at) {
        return at < tokens.size() ? tokens.get(at).type() : EOF;
    }
}
