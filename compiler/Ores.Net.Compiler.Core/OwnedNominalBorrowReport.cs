using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    /// <summary>Observe the production nominal checker. This is a bounded
    /// single-unit ownership trace, not a second source admission path.</summary>
    public static string EmitOwnedNominalBorrowReport(string source, string sourcePath, string compilerSha)
    {
        if (compilerSha.Length != 40 || !compilerSha.All(Uri.IsHexDigit))
            throw new FormatException("Compiler commit must be a full hexadecimal Git SHA");
        return ReadWithLoopLoans(loans => BorrowReport(source, sourcePath, compilerSha, loans));
    }

    private static string BorrowReport(string source, string sourcePath, string compilerSha, LoopLoans loans)
    {
        var observer = new NominalSourceReader.BorrowObserver(source, sourcePath, compilerSha);
        try
        {
            ValidateSourceInput(source);
            if (ReadNominalImportHeader(source, null, false).Count != 0)
                throw new FormatException("NET_NOMINAL_IMPORT: linked borrow reports require linked ownership metadata");
            var reader = new NominalSourceReader([new ResolvedSourceUnit("root", source, true, null, [])]) { KnownLoopLoans = loans };
            reader.borrowObserver = observer;
            reader.Emit();
        }
        catch (FormatException error) { observer.Reject(error.Message); }
        return observer.Report();
    }

    private sealed partial class NominalSourceReader
    {
        internal BorrowObserver? borrowObserver;

        internal sealed class BorrowObserver(string source, string sourcePath, string compilerSha)
        {
            private readonly List<JsonObject> records = [];
            private readonly string sourceSha = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(source))).ToLowerInvariant();
            private int nextFunction;
            private FunctionTrace? trace;

            private sealed record TypedOperation(int Id, int SourceNode, string Effect, JsonObject Operation);
            private sealed class Block(int id)
            {
                internal int Id { get; } = id;
                internal List<TypedOperation> Operations { get; } = [];
                internal List<int> Successors { get; } = [];
                internal bool Visited { get; set; }
                internal bool Terminal { get; set; }
            }
            private sealed class FunctionTrace(string function, int id, int start)
            {
                internal string Function { get; } = function;
                internal int Id { get; } = id;
                internal int Start { get; } = start;
                internal int NextOwner;
                internal int NextLoan;
                internal int NextOperation;
                internal int ChildDepth;
                internal string? Unavailable;
                internal Dictionary<Binding, int> Owners { get; } = [];
                internal Dictionary<Binding, (int Root, int Loan)> FormalLoans { get; } = [];
                internal Dictionary<Loan, (int Root, int Loan)> Loans { get; } = [];
                internal List<(int Block, int Id)> Census { get; } = [];
                internal List<Block> Blocks { get; } = [new Block(0) { Visited = true }];
                internal Block? Current { get; set; }
            }
            internal sealed record Branch(int FalseBlock, int Join);
            internal sealed record Loop(int Head, int Exit, int ScopeCount);
            internal sealed record Handler(int Catch, int Join, int ScopeCount);
            private readonly Stack<Branch> branches = [];
            private readonly Stack<Loop> loops = [];
            private readonly Stack<Handler> handlers = [];

            internal void Begin(string function, int start, bool supported)
            {
                if (trace is not null) throw new InvalidOperationException("Nested report function");
                branches.Clear(); loops.Clear(); handlers.Clear();
                trace = new FunctionTrace(function, ++nextFunction, start);
                trace.Current = trace.Blocks[0];
                if (!supported) Unavailable("callable outside net checked nominal ownership profile");
            }

            internal void Unavailable(string reason)
            {
                if (trace is not null) trace.Unavailable ??= reason;
            }

            private bool Active => trace is { Unavailable: null, ChildDepth: 0, Current: not null };
            private Block NewBlock() { var block = new Block(trace!.Blocks.Count); trace.Blocks.Add(block); return block; }
            private void Select(int id) { trace!.Current = trace.Blocks[id]; trace.Current.Visited = true; }
            private void Link(int destination)
            {
                if (trace!.Current is { Terminal: false } block)
                {
                    if (!block.Successors.Contains(destination)) block.Successors.Add(destination);
                    trace.Current = null;
                }
            }
            private void Op(int node, JsonObject operation, string effect = "Ownership")
            {
                if (trace is { ChildDepth: > 0 })
                {
                    if (effect != "Control") Unavailable("task-local operation requires an independent checked task graph");
                    return;
                }
                if (!Active) return;
                if (trace!.NextOperation >= 8192 || trace.Blocks.Count > 2048)
                {
                    Unavailable("ownership report budget exhausted"); return;
                }
                int id = ++trace.NextOperation;
                Block block = trace.Current!;
                // Census comes from the typed checker action before wire lowering.
                trace.Census.Add((block.Id, id));
                block.Operations.Add(new TypedOperation(id, Math.Max(1, node + 1), effect, operation));
            }

            internal void EnterChild() { if (trace is { } t) t.ChildDepth++; }
            internal void LeaveChild() { if (trace is { } t) t.ChildDepth--; }
            internal void ChildCapture() => Unavailable("capturing task body requires a separate checked ownership graph");

            private int NewOwner() => ++trace!.NextOwner;
            private int NewLoan() => ++trace!.NextLoan;
            private (int Root, int Loan) Alias(Binding binding)
            {
                if (trace!.FormalLoans.TryGetValue(binding, out var formal)) return formal;
                if (binding.Loan is { } loan && trace.Loans.TryGetValue(loan, out var known)) return known;
                return (trace.Owners.GetValueOrDefault(binding), 0);
            }

            internal void Bind(Binding binding, int node, int movedOwner = 0, bool parameter = false)
            {
                if (trace is { ChildDepth: > 0 }) { Unavailable("task-local ownership requires an independent task graph"); return; }
                if (!Active) return;
                if (binding.Loan is { } loan)
                {
                    BeginLoan(loan, node); return;
                }
                if (parameter && !binding.Type.Copy && !binding.Owns)
                {
                    // Abstract Copy witness represents the caller's borrowed
                    // authority, not independent ownership of the referent.
                    int external = NewOwner(), id = NewLoan();
                    Op(node, new JsonObject { ["op"] = "Init", ["owner"] = external, ["copy"] = true, ["send"] = false });
                    Op(node, new JsonObject { ["op"] = "Borrow", ["owner"] = external, ["loan"] = id, ["kind"] = binding.Writable ? "Mutable" : "Shared" });
                    trace!.FormalLoans.Add(binding, (external, id));
                    return;
                }
                int owner = movedOwner != 0 ? movedOwner : NewOwner();
                trace!.Owners.Add(binding, owner);
                if (movedOwner == 0)
                    Op(node, new JsonObject { ["op"] = "Init", ["owner"] = owner, ["copy"] = binding.Type.Copy, ["send"] = binding.Type.Scalar });
            }

            internal void Read(Binding binding, int node)
            {
                if (!Active) return;
                (int owner, int loan) = Alias(binding);
                if (owner <= 0) { Unavailable("untracked typed source place"); return; }
                if (loan != 0) Op(node, new JsonObject { ["op"] = "ReadThrough", ["owner"] = owner, ["loan"] = loan });
                else Op(node, new JsonObject { ["op"] = "Read", ["owner"] = owner });
            }

            internal int Move(Binding binding, int node)
            {
                if (!Active) return 0;
                (int from, int loan) = Alias(binding);
                if (from <= 0 || loan != 0) { Unavailable("move without a checked whole owner"); return 0; }
                int into = NewOwner(); Op(node, new JsonObject { ["op"] = "Move", ["from"] = from, ["into"] = into }); return into;
            }

            internal int InitializeTemporary(NominalType type, int node)
            {
                if (!Active) return 0;
                int owner = NewOwner();
                Op(node, new JsonObject { ["op"] = "Init", ["owner"] = owner, ["copy"] = type.Copy, ["send"] = type.Scalar });
                return owner;
            }

            internal void DropScalar(Binding binding, int node)
            {
                if (!Active) return;
                (int owner, int loan) = Alias(binding);
                if (owner == 0 || loan != 0) { Unavailable("scalar drop without a checked local slot"); return; }
                Op(node, new JsonObject { ["op"] = "Drop", ["owner"] = owner });
            }

            internal void DropTemporary(int owner, int node)
            {
                if (owner != 0) Op(node, new JsonObject { ["op"] = "Drop", ["owner"] = owner });
            }

            internal void BeginLoan(Loan loan, int node)
            {
                if (!Active) return;
                (int owner, int existing) = Alias(loan.Root);
                if (owner == 0 || existing != 0) { Unavailable("derived loan needs a canonical reborrow proof"); return; }
                int id = NewLoan(); trace!.Loans.Add(loan, (owner, id));
                Op(node, new JsonObject { ["op"] = "Borrow", ["owner"] = owner, ["loan"] = id, ["kind"] = loan.Mutable ? "Mutable" : "Shared" });
            }

            internal void ReadThrough(Loan loan, int node)
            {
                if (Active && trace!.Loans.TryGetValue(loan, out var reference))
                    Op(node, new JsonObject { ["op"] = "ReadThrough", ["owner"] = reference.Root, ["loan"] = reference.Loan });
            }

            internal void EndLoan(Loan loan, int node)
            {
                if (Active && trace!.Loans.TryGetValue(loan, out var reference))
                    Op(node, new JsonObject { ["op"] = "EndBorrow", ["loan"] = reference.Loan });
            }

            internal void LeaveScope(IEnumerable<Binding> bindings, int node)
            {
                if (!Active) return;
                foreach (Binding binding in bindings.Reverse())
                {
                    if (binding.Loan is { Active: true } loan) EndLoan(loan, node);
                    else if (trace!.Owners.TryGetValue(binding, out int owner))
                        Op(node, new JsonObject { ["op"] = "DropIfOwned", ["owner"] = owner });
                }
            }

            internal void Return(IEnumerable<Loan> activeLoans, int node)
            {
                if (!Active) return;
                foreach (Loan loan in activeLoans.Reverse()) EndLoan(loan, node);
                foreach (var formal in trace!.FormalLoans.Values) Op(node, new JsonObject { ["op"] = "EndBorrow", ["loan"] = formal.Loan });
                Op(node, new JsonObject { ["op"] = "Return" }, "Control");
                trace.Current!.Terminal = true; trace.Current = null;
            }

            internal void Suspend(int node) => Op(node, new JsonObject { ["op"] = "Suspend" }, "Suspension");

            internal void IfStart()
            {
                if (!Active) return;
                Block yes = NewBlock(), no = NewBlock(), join = NewBlock();
                trace!.Current!.Successors.Add(yes.Id);
                trace.Current.Successors.Add(no.Id);
                branches.Push(new Branch(no.Id, join.Id)); Select(yes.Id);
            }
            internal void IfElse()
            {
                if (trace is not { Unavailable: null, ChildDepth: 0 } || branches.Count == 0) return;
                Branch branch = branches.Peek(); Link(branch.Join); Select(branch.FalseBlock);
            }
            internal void IfEnd()
            {
                if (trace is not { Unavailable: null, ChildDepth: 0 } || branches.Count == 0) return;
                Branch branch = branches.Pop(); Link(branch.Join);
                if (trace.Blocks.Any(block => block.Successors.Contains(branch.Join))) Select(branch.Join);
            }
            internal void LoopStart(int scopeCount)
            {
                if (!Active) return;
                Block head = NewBlock(), exit = NewBlock(); Link(head.Id);
                loops.Push(new Loop(head.Id, exit.Id, scopeCount)); Select(head.Id);
            }
            private void ExitScopes(IReadOnlyList<Dictionary<string, Binding>> scopes, int first, int node)
            {
                for (int i = scopes.Count - 1; i >= first; i--) LeaveScope(scopes[i].Values, node);
            }
            internal void LoopExit(IReadOnlyList<Dictionary<string, Binding>> scopes, int node, bool breaks)
            {
                if (!Active || loops.Count == 0) return;
                Loop loop = loops.Peek(); ExitScopes(scopes, loop.ScopeCount, node);
                Link(breaks ? loop.Exit : loop.Head);
            }
            internal void LoopEnd()
            {
                if (trace is not { Unavailable: null, ChildDepth: 0 } || loops.Count == 0) return;
                Loop loop = loops.Pop(); Link(loop.Head);
                if (trace.Blocks.Any(block => block.Successors.Contains(loop.Exit))) Select(loop.Exit);
            }
            internal void TryStart(int scopeCount)
            {
                if (!Active) return;
                Block body = NewBlock(), handler = NewBlock(), join = NewBlock();
                // The production catch admission conservatively includes the
                // entry state before any statement in its protected body.
                trace!.Current!.Successors.Add(body.Id);
                trace.Current.Successors.Add(handler.Id);
                handlers.Push(new Handler(handler.Id, join.Id, scopeCount)); Select(body.Id);
            }
            internal void Throw(IReadOnlyList<Dictionary<string, Binding>> scopes, IEnumerable<Loan> activeLoans, int node)
            {
                if (!Active) return;
                if (handlers.Count == 0) { Return(activeLoans, node); return; }
                Handler handler = handlers.Peek(); ExitScopes(scopes, handler.ScopeCount, node); Link(handler.Catch);
            }
            internal void ExitCallTemporaries(IEnumerable<CallTemporary> temporaries, int node)
            {
                foreach (CallTemporary temporary in temporaries.Reverse())
                {
                    if (temporary.BorrowedOwner is { } owner) LeaveScope([owner], node);
                    else DropTemporary(temporary.TransferredOwner, node);
                }
            }

            internal void ExceptionalMove(IReadOnlyList<Dictionary<string, Binding>> scopes,
                IEnumerable<Loan> callLoans, IEnumerable<CallTemporary> temporaries, int movedOwner, int node)
            {
                if (!Active || handlers.Count == 0) return;
                Handler handler = handlers.Peek();
                Block normal = NewBlock(), failed = NewBlock();
                trace!.Current!.Successors.Add(normal.Id);
                trace.Current.Successors.Add(failed.Id);
                Select(failed.Id);
                // No invocation can outlive failure of its argument evaluation.
                // End caller-owned temporary loans and retire unpublished
                // moved operands before unwinding enclosing lexical scopes.
                foreach (Loan loan in callLoans.Reverse()) EndLoan(loan, node);
                DropTemporary(movedOwner, node);
                ExitCallTemporaries(temporaries, node);
                ExitScopes(scopes, handler.ScopeCount, node);
                Link(handler.Catch);
                Select(normal.Id);
            }
            internal Handler? TryCatch()
            {
                if (trace is not { Unavailable: null, ChildDepth: 0 } || handlers.Count == 0) return null;
                Handler handler = handlers.Pop(); Link(handler.Join);
                if (trace.Blocks.Any(block => block.Successors.Contains(handler.Catch))) Select(handler.Catch);
                else Unavailable("exceptional edges without an explicit checked throw are not exported");
                return handler;
            }
            internal void TryEnd(Handler? handler)
            {
                if (trace is not { Unavailable: null, ChildDepth: 0 } || handler is null) return;
                Link(handler.Join);
                if (trace.Blocks.Any(block => block.Successors.Contains(handler.Join))) Select(handler.Join);
            }

            private static string LocalCode(string message, string? lastOp)
            {
                if (message.StartsWith("NET_NOMINAL_MUTABILITY:", StringComparison.Ordinal)) return "E_MUTABILITY";
                if (message.StartsWith("NET_NOMINAL_MOVED:", StringComparison.Ordinal)) return "E_MOVED";
                if (message.StartsWith("NET_NOMINAL_DROPPED:", StringComparison.Ordinal)) return "E_DROPPED";
                if (message.StartsWith("NET_NOMINAL_LIFETIME:", StringComparison.Ordinal)) return "E_LIFETIME";
                if (message.StartsWith("NET_NOMINAL_BORROW:", StringComparison.Ordinal) ||
                    message.StartsWith("NET_NOMINAL_TASK:", StringComparison.Ordinal))
                    return lastOp == "Suspend" || message.Contains("E_BORROW_ACROSS_SUSPENSION:", StringComparison.Ordinal) ? "E_LOAN_SUSPEND" : "E_BORROW";
                if (message.StartsWith("NET_NOMINAL_OWNERSHIP:", StringComparison.Ordinal)) return "E_BORROW";
                return "E_SYNTAX";
            }

            internal void Accept(int node)
            {
                if (trace is null) return;
                if (trace.Current is not null && trace.Unavailable is null)
                    Unavailable("callable has no recorded checked terminal path");
                Finish(null, node);
            }
            internal void Reject(string message)
            {
                if (trace is null)
                {
                    Begin("<module>", 0, false);
                    Unavailable("compiler rejected before checking a callable");
                }
                if (!message.StartsWith("NET_NOMINAL_MOVED:", StringComparison.Ordinal) &&
                    !message.StartsWith("NET_NOMINAL_DROPPED:", StringComparison.Ordinal) &&
                    !message.StartsWith("NET_NOMINAL_BORROW:", StringComparison.Ordinal) &&
                    !message.StartsWith("NET_NOMINAL_TASK:", StringComparison.Ordinal))
                    Unavailable("source or signature rejected before a complete ownership graph");
                Finish(message, trace!.Start);
            }
            private void Finish(string? failure, int node)
            {
                FunctionTrace t = trace!;
                string? lastOp = t.Current?.Operations.LastOrDefault()?.Effect == "Suspension" ? "Suspend" : null;
                var local = new JsonObject { ["verdict"] = failure is null ? "accept" : "reject",
                    ["code"] = failure is null ? null : LocalCode(failure, lastOp) };
                if (failure is not null) local["message"] = failure;
                var record = new JsonObject
                {
                    ["schema"] = "atto-borrow-backend-report-v1", ["backend"] = "net",
                    ["compilerGitSha"] = compilerSha, ["sourcePath"] = sourcePath, ["case"] = null,
                    ["function"] = t.Function, ["local"] = local,
                    ["note"] = "Actual .NET checked nominal ownership actions, checking-cursor source token offsets, and control-flow events; action census precedes wire lowering. Rejected graph covers checked prefix. No independent whole-frontend typed IR census."
                };
                if (t.Unavailable is null)
                {
                    // A rejected callable has no emitted executable. Retain the
                    // observed prefix and its analysis-abort terminal; unvisited
                    // reserved blocks never become fictional source operations.
                    foreach (Block block in t.Blocks)
                        block.Successors.RemoveAll(destination => !t.Blocks[destination].Visited);
                    var reachable = new HashSet<int>();
                    var pending = new Stack<int>(); pending.Push(0);
                    while (pending.TryPop(out int id))
                        if (reachable.Add(id)) foreach (int successor in t.Blocks[id].Successors) pending.Push(successor);
                    foreach (int id in reachable)
                    {
                        Block block = t.Blocks[id];
                        if (!block.Terminal && block.Successors.Count == 0)
                        {
                            if (failure is null) { t.Unavailable = "incomplete control-flow graph"; break; }
                            t.Current = block; Op(node, new JsonObject { ["op"] = "Return" }, "Control"); block.Terminal = true;
                        }
                    }
                    if (t.Unavailable is null)
                        record["mir"] = new JsonObject
                        {
                            ["version"] = "atto-borrow-mir-v1",
                            ["producer"] = new JsonObject { ["compilerGitSha"] = compilerSha, ["sourceSha256"] = sourceSha,
                                ["sourceUnitId"] = 1, ["functionId"] = t.Id },
                            ["entry"] = 0,
                            ["expectedInstructionIds"] = new JsonArray(t.Census.Where(item => reachable.Contains(item.Block))
                                .Select(item => (JsonNode?)item.Id).ToArray()),
                            ["blocks"] = new JsonArray(t.Blocks.Where(block => reachable.Contains(block.Id)).Select(block => (JsonNode?)new JsonObject
                            {
                                ["id"] = block.Id,
                                ["instructions"] = new JsonArray(block.Operations.Select(operation => (JsonNode?)new JsonObject
                                {
                                    ["instructionId"] = operation.Id, ["sourceNodeId"] = operation.SourceNode,
                                    ["effect"] = operation.Effect, ["op"] = operation.Operation
                                }).ToArray()),
                                ["successors"] = new JsonArray(block.Successors.Select(id => (JsonNode?)id).ToArray())
                            }).ToArray())
                        };
                }
                if (t.Unavailable is not null) record["mirUnavailable"] = t.Unavailable;
                records.Add(record); trace = null;
            }
            internal string Report() => string.Join("\n", records.Select(record => record.ToJsonString())) + "\n";
        }
    }
}
