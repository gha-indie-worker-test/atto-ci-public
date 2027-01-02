namespace Ores.Net.Compiler;

// `let a <- b` and `set a <- b`: a plain name after the arrow lends, and take!
// moves (atto-spec decisions/2026-12-31-arrow-borrows.md). A string or scalar is
// copied, so it has no limits.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // Loans that a `let` local took with the arrow, on any path to this point.
        // `set` can end them, so unlike Binding.Loan they are part of the flow state.
        private IEnumerable<Loan> ArrowLoans => scopes.SelectMany(scope => scope.Values)
            .Where(binding => binding.Live).SelectMany(binding => binding.Held).Where(loan => InScope(loan.Root));

        private bool InScope(Binding binding) => binding == selfBinding ||
            scopes.Any(scope => scope.ContainsValue(binding));

        // The value after an arrow. `borrow! b` says the same as `b`.
        private Value ArrowValue(NominalType? expected, Value? target = null)
        {
            int name = index + (Current.Text is "take!" or "borrow!" ? 1 : 0);
            if (target is { Path: "", Binding: { } own } && tokens[name].Text == own.Name && tokens[name + 1].Text == ";")
                throw Error("OWNERSHIP", $"`{own.Name}` cannot be set to itself");
            Value value;
            if (Take("borrow!"))
            {
                if (Current.Text == "mut") throw Error("BORROW", "the arrow lends read-only; leave out mut");
                guardReadBorrowDepth++;
                try { value = Prefix(); }
                finally { guardReadBorrowDepth--; }
                if (value.Mode == Access.Owned) throw Error("BORROW", "loan requires a live reference place");
            }
            else value = Expression(expected: expected);
            if (!value.Type.Owned || value.Mode is not (Access.Place or Access.Borrow)) return value;
            if (value.Binding is null)
                throw Error("BORROW", "loan from a temporary cannot escape its expression");
            EnsureReadable(value);
            return value with { Mode = Access.Borrow, Writable = false, ExplicitBorrow = true };
        }

        // `set a <- b` on a whole local: ends its loan or drops its value, and borrows b.
        private string LendToLocal(Value place, Value value)
        {
            Binding local = place.Binding!;
            RequireType(value, place.Type);
            RequireRetainableValue(value);
            Loan loan = ReturnedOrLexicalLoan(value, value.Binding!, false);
            loan.Borrower = local;
            if (local.KeptByLambda)
                throw Error("OWNERSHIP", $"a lambda keeps `{local.Name}` after the call, so it cannot borrow what the call can reach; use take! or copy!");
            if (loan.Root == local) throw Error("OWNERSHIP", $"`{local.Name}` cannot borrow from itself");
            string code = ReplaceLocal(place, value);
            local.Borrow(loan);
            RecordExceptionalMove(local);
            return code;
        }

        // Bytes are released when their owner gets a new value. A borrower must not
        // release what it was lent.
        private string ReplaceLocal(Value place, Value value)
        {
            Binding local = place.Binding!;
            if (place.Type != BytesType || !local.MayOwn) return $"{place.Code} = {value.Code}";
            if (local.Held.Count != 0)
                throw Error("OWNERSHIP", $"`{local.Name}` owns its bytes on one path and borrows them on another");
            return $"GuestBytes.Replace(ref {place.Code}, {value.Code})";
        }

        private void RequireLendersInScope(Binding binding)
        {
            if (binding.Held.FirstOrDefault(loan => !InScope(loan.Root)) is { } lost)
                throw Error("LIFETIME", $"`{binding.Name}` borrows `{lost.Root.Name}`, which is out of scope; " +
                    "use take! to move the value instead");
        }
    }
}
