namespace Ores.Net.Compiler;

// A loop body is read once, with the loans that exist when the loop starts. If a round
// ends with another loan (`set b <- a`), the next round starts with it too. Then the
// whole source is read again, with that loan at the start of the loop. Loans are only
// ever added, so this ends.
public static partial class OresStructuredParser
{
    private sealed record LoopLoan(string Loop, string Borrower, string Root, string Path, bool ReturnedRead);

    /// <summary>Thrown to read the source again, now that a loop is known to start with more loans.</summary>
    private sealed class ReadLoopAgain : Exception;

    private sealed class LoopLoans
    {
        // Each reading adds at least one loan. A source that needs more readings is refused.
        private const int MaxReadings = 32;
        private readonly HashSet<LoopLoan> known = [];
        private int readings;

        internal IEnumerable<LoopLoan> At(string loop) => known.Where(loan => loan.Loop == loop);

        /// <summary>False if nothing is new, so reading again would not help.</summary>
        internal bool Learn(IReadOnlyCollection<LoopLoan> loans)
        {
            if (readings == MaxReadings || loans.All(known.Contains)) return false;
            known.UnionWith(loans);
            readings++;
            return true;
        }
    }

    private static T ReadWithLoopLoans<T>(Func<LoopLoans, T> read)
    {
        var loans = new LoopLoans();
        while (true)
        {
            try { return read(loans); }
            catch (ReadLoopAgain) { }
        }
    }

    private sealed partial class NominalSourceReader
    {
        internal LoopLoans KnownLoopLoans { get; init; } = new();

        /// <summary>Call before the entry state of a loop is captured.</summary>
        private string StartLoop(int at)
        {
            string loop = TransferKey(at);
            foreach (LoopLoan known in KnownLoopLoans.At(loop))
            {
                if (InFlow(known.Borrower) is not { } borrower || InFlow(known.Root) is not { } root ||
                    Holds(borrower.Held, root, known.Path)) continue;
                borrowObserver?.Unavailable("a loan from an earlier round is outside the reported ownership profile");
                borrower.RestoreLoans([.. borrower.Held, new Loan(root, known.Path, false, known.ReturnedRead) { Borrower = borrower }],
                    borrower.MayOwn);
            }
            return loop;
        }

        private Binding? InFlow(string code) => scopes.SelectMany(scope => scope.Values)
            .Concat(selfBinding is null ? [] : [selfBinding]).FirstOrDefault(binding => binding.Code == code);

        private static bool Holds(IReadOnlyList<Loan>? held, Binding root, string path) =>
            (held ?? []).Any(loan => loan.Root == root && loan.Path == path);

        private void RequireLoopOwnersPreserved(LoopFlow loop)
        {
            foreach (var (binding, live) in loop.Entry)
                if (RepeatingMove(binding, live))
                    throw Error("MOVED", "outer owner consumed inside a repeating loop");
            var added = new List<LoopLoan>();
            Binding? refused = null, borrower = null;
            foreach (var (binding, live) in loop.Entry)
            {
                Loan[] later = [.. binding.Held.Where(loan => !Holds(live.Held, loan.Root, loan.Path))];
                // Bytes are released by their owner, so it must be known whether a variable owns them.
                if (binding.Type == BytesType && (later.Length != 0 || binding.MayOwn != live.MayOwn) ||
                    later.Any(loan => loan.Mutable || !loop.Entry.ContainsKey(loan.Root)))
                    refused = binding;
                else if (later.Length != 0)
                {
                    added.AddRange(later.Select(loan => new LoopLoan(loop.Name, binding.Code, loan.Root.Code, loan.Path, loan.ReturnedRead)));
                    borrower = binding;
                }
            }
            if (refused is null && added.Count == 0) return;
            if (refused is null && KnownLoopLoans.Learn(added)) throw new ReadLoopAgain();
            throw Error("BORROW", $"`{(refused ?? borrower)!.Name}` would still borrow when the loop starts again; " +
                "give it its own value before that, or declare it inside the loop");
        }
    }
}
