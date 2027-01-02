using System.Text;

namespace Ores.Net.Compiler;

// Parameters written `mut` or `rebind` can be lent a value or given it. The body
// decides whether a loan is enough (atto-spec
// decisions/2026-12-31-ownership-operators-call-site-only.md).
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // `Transfer` is set on a `mut` or `rebind` formal: the call may pass
        // ownership with take!. It names the formal within one set of type arguments.
        // `AlwaysGiven` says why a call may not lend, when that is not the body's choice.
        private sealed record Parameter(string Name, NominalType Type, ParameterMode Mode, string? NamedLifetime = null,
            string? Transfer = null, bool Rebind = false, bool Writable = true, string? AlwaysGiven = null)
        {
            // An owned argument moves into a formal that accepts ownership, also
            // when its body only borrows.
            internal Parameter For(string argument) =>
                Transfer is not null && argument is ("take!" or "new") ? this with { Mode = ParameterMode.Take } : this;

            // An implementation accepts every loan and every transfer that its
            // interface accepts.
            internal bool Implements(Parameter required) => Type == required.Type &&
                (required.Mode == ParameterMode.Take
                    ? Mode == ParameterMode.Take || Transfer is not null
                    : Mode == required.Mode && (Transfer is not null || required.Transfer is null));
        }

        // The `mut` and `rebind` formals whose body keeps the value.
        private readonly HashSet<string> keptParameters = new(StringComparer.Ordinal);

        // The same formal can keep an Item and only read an int.
        private string TransferKey(int at) => $"{currentScope.Unit.Identity}:{at}:" +
            (typeArguments is null ? "" : string.Join(",", typeArguments.Select(pair => pair.Key + "=" + DescribeType(pair.Value))));

        // Uses a second reader, whose output is thrown away.
        private void InferKeptParameters(bool allowLibrary)
        {
            if (!sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text is "mut" or "rebind"))) return;
            var trial = new NominalSourceReader(sourceUnits) { KnownLoopLoans = KnownLoopLoans };
            // A source error is reported by the ordinary pass.
            try { trial.Prepare(allowLibrary); }
            catch (FormatException) { return; }
            trial.FindKeptParameters();
            keptParameters.UnionWith(trial.keptParameters);
        }

        // A formal keeps its value when the body checks with the value owned but not
        // with the value lent. A body that fails both ways keeps the loan as written,
        // and the ordinary pass reports the error. The answer never depends on another
        // callable: passing `take!` on needs an owned value however the callee uses it.
        // If a lambda or a task needs the value owned, the error that is left is the useful one.
        private void FindKeptParameters()
        {
            var seen = new HashSet<Method>(ReferenceEqualityComparer.Instance);
            bool found = true;
            // Reading a body can name new generic instances, whose bodies follow.
            while (found)
            {
                found = false;
                foreach (Method declaration in Bodies().ToArray())
                {
                    if (!seen.Add(declaration)) continue;
                    found = true;
                    int[] open = Enumerable.Range(0, declaration.Parameters.Count).Where(at =>
                        declaration.Parameters[at] is { Transfer: not null, Mode: not ParameterMode.Take }).ToArray();
                    if (open.Length == 0)
                    {
                        if (templates.Count != 0) Checks(declaration, []);
                        continue;
                    }
                    if (Checks(declaration, [])) continue;
                    bool needsOwner = NeedsOwner();
                    if (!Checks(declaration, open))
                    {
                        if (needsOwner && !NeedsOwner())
                            keptParameters.UnionWith(open.Select(at => declaration.Parameters[at].Transfer!));
                        continue;
                    }
                    foreach (int lent in open)
                        if (open.Length == 1 || !Checks(declaration, open.Where(at => at != lent)))
                            keptParameters.Add(declaration.Parameters[lent].Transfer!);
                }
            }
        }

        private IEnumerable<Method> Bodies()
        {
            // A row compiles the methods of its class, which are checked there.
            foreach (Class owner in classes.Values.Where(owner => !owner.Interface && owner.RowOf is null))
            {
                foreach (Method constructor in owner.Constructors) yield return constructor;
                // A generic class's method is compiled only when it is called.
                foreach (Method member in owner.Methods.Values.SelectMany(overloads => overloads))
                    if (owner.TypeArguments is null || usedMembers.Contains(member)) yield return member;
            }
            foreach (Method function in functions.Values) yield return function;
            foreach (HttpActor actor in httpActors.Values)
                foreach (Method? body in actor.Helpers.Values.Append(actor.OnStart).Append(actor.Receive))
                    if (body is not null) yield return body;
            foreach (LocalActor actor in localActors.Values)
                foreach (Method? body in actor.Helpers.Values.Append(actor.Init).Append(actor.Start).Append(actor.TearDown).Append(actor.Receive))
                    if (body is not null) yield return body;
        }

        private bool Checks(Method declaration, IEnumerable<int> owned)
        {
            Parameter[] parameters = [.. declaration.Parameters];
            foreach (int at in owned) parameters[at] = parameters[at] with { Mode = ParameterMode.Take };
            Method read = declaration with { Parameters = parameters };
            if (parksForOutput.Contains(declaration)) parksForOutput.Add(read);
            // The body before this one may have stopped at an error.
            output = new StringBuilder();
            inStateGuard = inMigration = spawnArguments = false;
            guardMoveDepth = guardReadBorrowDepth = conditionalDepth = stateGuardScope = depth = emittedStatements = 0;
            try { EmitMethod(read); }
            catch (FormatException failure) { refusal = failure.Message; return false; }
            return true;
        }

        private bool NeedsOwner() => refusal.Contains("is only lent here", StringComparison.Ordinal) ||
            refusal.Contains("take! requires an owning local place", StringComparison.Ordinal);

        private string refusal = "";
    }
}
