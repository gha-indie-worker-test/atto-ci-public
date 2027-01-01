namespace Ores.Net.Compiler;

/// <summary>Opt-in closed scalar CFG call retargeting. All emitted helpers
/// are private static MethodDefs; no frame-observation or external binding
/// contract. Preserve each existing SSA definition and its execution order.</summary>
internal static class ScalarProjectedWrapperElision
{
    private sealed record Plan(string Target, int[] Slots);
    internal static (VerifiedCfgModule Module, int Count) Rewrite(VerifiedCfgModule module)
    {
        var plans = new Dictionary<string, Plan>(StringComparer.Ordinal);
        var earlier = new Dictionary<string, VerifiedCfgFunction>(StringComparer.Ordinal);
        var signatures = new Dictionary<string, CfgCallSignature>(StringComparer.Ordinal);
        var result = new List<VerifiedCfgFunction>();
        int count = 0;
        // Existing source order is an acyclicity witness: every call must
        // resolve to a previously verified helper, never main or itself.
        VerifiedCfgFunction Admit(VerifiedCfgFunction f)
        {
            if (f.ResultType != IrValueType.I64 || f.Parameters.Count > 8 ||
                f.Parameters.Any(t => t != IrValueType.I64) ||
                f.Blocks.Count != 1 || f.Blocks[0].OverflowTarget is not null ||
                f.Blocks[0].Parameters.Count != 0 || f.Blocks[0].Terminator is not CfgReturn)
                throw new FormatException("E_PROJECTED_WRAPPER_PROFILE: closed straight-line i64 only");
            foreach (var op in f.Blocks[0].Instructions)
                if (op.Type != IrValueType.I64 || op.Opcode is not
                    (CfgOpcode.Argument or CfgOpcode.ConstantI64 or CfgOpcode.CheckedAdd or
                    CfgOpcode.CheckedSubtract or CfgOpcode.CheckedMultiply or CfgOpcode.Call))
                    throw new FormatException("E_PROJECTED_WRAPPER_PROFILE: unsupported operation");
            return OresCfgVerifier.Verify(new CfgFunction(f.Name, f.ResultType, f.Entry,
                f.Blocks, f.Parameters), signatures);
        }
        VerifiedCfgFunction Retarget(VerifiedCfgFunction f)
        {
            var block = f.Blocks[0];
            var rewritten = block.Instructions.Select(op =>
            {
                if (op.Opcode != CfgOpcode.Call || op.Target is null ||
                    !plans.TryGetValue(op.Target, out var plan)) return op;
                // All actuals are already evaluated SSA IDs. Keep all original
                // producer instructions, including those now unused.
                var args = plan.Slots.Select(slot => op.Arguments![slot]).ToArray();
                count++;
                return op with { Target = plan.Target, Arguments = args };
            }).ToArray();
            return OresCfgVerifier.Verify(new CfgFunction(f.Name, f.ResultType, f.Entry,
                new[] { block with { Instructions = rewritten } }, f.Parameters), signatures);
        }
        foreach (var original in module.Helpers)
        {
            var f = Admit(original);
            var block = f.Blocks[0];
            var ops = block.Instructions;
            // Derive plan from original (not rewritten) graph; no chaining.
            if (ops.Count == f.Parameters.Count + 1 &&
                ops[^1] is { Opcode: CfgOpcode.Call, Target: not null, Arguments: not null } call &&
                ((CfgReturn)block.Terminator).ValueId == call.ResultId &&
                earlier.TryGetValue(call.Target, out var target) &&
                target.Blocks[0].Instructions.All(op => op.Opcode != CfgOpcode.Call))
            {
                var slots = new Dictionary<int, int>();
                bool pure = true;
                for (int i = 0; i < f.Parameters.Count; i++)
                {
                    var op = ops[i];
                    if (op.Opcode != CfgOpcode.Argument || op.I64Constant != i)
                    { pure = false; break; }
                    slots.Add(op.ResultId, i);
                }
                if (pure && call.Arguments.All(slots.ContainsKey))
                    plans.Add(f.Name, new Plan(call.Target, call.Arguments.Select(id => slots[id]).ToArray()));
            }
            var next = Retarget(f);
            earlier.Add(f.Name, f);
            signatures.Add(f.Name, new CfgCallSignature(f.ResultType, f.Parameters));
            result.Add(next);
        }
        var main = Retarget(Admit(module.Main));
        return (new VerifiedCfgModule(main, result.AsReadOnly()), count);
    }
}
