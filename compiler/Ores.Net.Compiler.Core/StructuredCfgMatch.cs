namespace Ores.Net.Compiler;

public static partial class OresStructuredCfgLowering
{
    private sealed partial class Builder
    {
        private int MatchValue(StructuredMatchValue expression, ref Block block,
            Dictionary<string, Binding> variables)
        {
            var (join, value) = LowerMatch(expression.Match, block, variables);
            block = join ?? throw new FormatException("Value match has no continuation");
            return value;
        }

        private (Block? Join, int Value) LowerMatch(StructuredMatch match, Block block,
            Dictionary<string, Binding> variables,
            Action<Block, Dictionary<string, Binding>, int?>? enclosingExit = null)
        {
            Binding subject;
            int tag;
            if (match.Subject.Type == IrValueType.OptionI64)
            {
                var parts = OptionParts(match.Subject, ref block, variables);
                subject = new Binding(IrValueType.OptionI64, parts.Tag, parts.Payload);
                tag = parts.Tag;
            }
            else
            {
                int value = Expression(match.Subject, ref block, variables);
                subject = new Binding(match.Subject.Type, value);
                tag = !subject.Type.IsResult() ? value
                    : Emit(block, CfgOpcode.ResultIsOk, IrValueType.Bool, left: value);
            }

            var continuation = new LexicalContinuation(this, variables, match.Type,
                writeBack: match.Type == IrValueType.Void ||
                    match.Arms.Any(arm => arm.Value is StructuredSyncTaskValue { Task.WriteBack: true }));

            MatchTags remaining = MatchTags.Any;
            foreach (var arm in match.Arms)
            {
                bool testsPattern = arm.LiteralGroup is not null || arm.Literal is not null || (arm.Tags & remaining) != remaining;
                Block? next = testsPattern || arm.Guard is not null ? NewBlock() : null;
                Block selected = block;
                if (testsPattern)
                {
                    selected = NewBlock();
                    // Every literal shares the one selected body; each test
                    // uses the saved SSA subject and only the last miss exits.
                    if (arm.LiteralGroup is { } group)
                    {
                        if (group.Count == 0) throw new FormatException("Empty switch literal group");
                        long lo = group.Min(), hi = group.Max();
                        ulong span = unchecked((ulong)hi - (ulong)lo);
                        if (subject.Type == IrValueType.I64 && group.Count >= 8 &&
                            group.Count <= 64 && span < 128)
                        {
                            // Absolute residues are injective within the admitted signed
                            // interval. All masks are compiler-owned constants; no guest
                            // arrays, boxing, checked subtraction or dynamic code.
                            ulong low = 0, high = 0;
                            foreach (long label in group)
                            {
                                ulong residue = unchecked((ulong)label) & 127UL;
                                ulong bit = 1UL << (int)(residue & 63UL);
                                if (residue < 64UL) low |= bit;
                                else high |= bit;
                            }
                            int Constant(Block b, long value) =>
                                Emit(b, CfgOpcode.ConstantI64, IrValueType.I64, value: value);
                            int Binary(Block b, CfgOpcode op, IrValueType type, int lhs, int rhs) =>
                                Emit(b, op, type, left: lhs, right: rhs);
                            void Branch(Block b, int condition, Block yes, Block no) =>
                                b.Terminator = new CfgBranch(condition, yes.Name, [], no.Name, []);
                            var upper = NewBlock();
                            var word = NewBlock();
                            var lowBlock = NewBlock();
                            var highBlock = NewBlock();
                            int lowerCheck = Binary(block, CfgOpcode.GreaterThanOrEqualI64,
                                IrValueType.Bool, subject.ValueId, Constant(block, lo));
                            Branch(block, lowerCheck, upper, next!);
                            int upperCheck = Binary(upper, CfgOpcode.LessThanOrEqualI64,
                                IrValueType.Bool, subject.ValueId, Constant(upper, hi));
                            Branch(upper, upperCheck, word, next!);
                            int selectBit = Binary(word, CfgOpcode.BitAndI64, IrValueType.I64,
                                subject.ValueId, Constant(word, 64));
                            int selectLow = Binary(word, CfgOpcode.EqualI64, IrValueType.Bool,
                                selectBit, Constant(word, 0));
                            Branch(word, selectLow, lowBlock, highBlock);
                            void TestWord(Block b, ulong mask)
                            {
                                int distance = Binary(b, CfgOpcode.BitAndI64, IrValueType.I64,
                                    subject.ValueId, Constant(b, 63));
                                int shifted = Binary(b, CfgOpcode.ShiftRightLogicalI64, IrValueType.I64,
                                    Constant(b, unchecked((long)mask)), distance);
                                int bit = Binary(b, CfgOpcode.BitAndI64, IrValueType.I64,
                                    shifted, Constant(b, 1));
                                int hit = Binary(b, CfgOpcode.EqualI64, IrValueType.Bool,
                                    bit, Constant(b, 1));
                                Branch(b, hit, selected, next!);
                            }
                            TestWord(lowBlock, low);
                            TestWord(highBlock, high);
                            block = next!;
                        }
                        else
                        {
                            for (int i = 0; i < group.Count; i++)
                            {
                                int constant = Emit(block, CfgOpcode.ConstantI64, IrValueType.I64, value: group[i]);
                                int equals = Emit(block, CfgOpcode.EqualI64, IrValueType.Bool,
                                    left: subject.ValueId, right: constant);
                                Block miss = i + 1 == group.Count ? next! : NewBlock();
                                block.Terminator = new CfgBranch(equals, selected.Name, [], miss.Name, []);
                                block = miss;
                            }
                        }
                    }
                    else
                    {
                    int condition = tag;
                    if (arm.Literal is long literal)
                    {
                        int constant = Emit(block, CfgOpcode.ConstantI64, IrValueType.I64, value: literal);
                        condition = Emit(block, CfgOpcode.EqualI64, IrValueType.Bool, left: subject.ValueId, right: constant);
                    }
                    bool inverted = arm.Tags == MatchTags.Negative;
                    block.Terminator = new CfgBranch(condition, inverted ? next!.Name : selected.Name, [],
                        inverted ? selected.Name : next!.Name, []);
                    }
                }

                var environment = new Dictionary<string, Binding>(variables, StringComparer.Ordinal);
                if (arm.Binding is { } binder)
                    environment.Add(binder, MatchBinding(arm, subject, selected));

                if (arm.Guard is { } guard)
                {
                    int success = Expression(guard, ref selected, environment);
                    var guardedBody = NewBlock();
                    selected.Terminator = new CfgBranch(success, guardedBody.Name, [], next!.Name, []);
                    selected = guardedBody;
                }
                else remaining &= ~arm.Tags;

                if (arm.Value is { } expression)
                {
                    if (arm.Body is { } prefix)
                    {
                        // Only the selected edge evaluates the fixed prefix.
                        selected = EmitStatements(prefix, selected, environment)
                            ?? throw new FormatException("Value match prefix cannot terminate");
                    }
                    int value = PackedValue(expression, ref selected, environment);
                    continuation.Finish(selected, environment, value);
                }
                else
                {
                    var end = EmitStatements(arm.Body!, selected, environment,
                        match.IsSwitch ? enclosingExit : continuation.Finish);
                    if (end is not null) continuation.Finish(end, environment, null);
                }

                if (next is not null) block = next;
            }
            if (remaining != 0) throw new FormatException("Missing verified exhaustive match witness");
            return continuation.Complete();
        }

        private Binding MatchBinding(StructuredMatchArm arm, Binding subject, Block block)
        {
            if (arm.WholeAlias || arm.Tags == MatchTags.Any) return subject;
            if (subject.Type == IrValueType.OptionI64)
                return new Binding(IrValueType.I64, subject.PayloadId!.Value);
            if (arm.BindingType == IrValueType.OptionI64)
            {
                var (tag, payload) = UnwrapResultOption(subject.ValueId, block);
                return new Binding(IrValueType.OptionI64, tag, payload);
            }
            var operation = arm.Tags == MatchTags.Positive ? CfgOpcode.ResultUnwrap
                : arm.BindingType == IrValueType.GuestText ? CfgOpcode.ResultUnwrapTextErr : CfgOpcode.ResultUnwrapErr;
            IrValueType type = arm.BindingType!.Value;
            return new Binding(type, Emit(block, operation, type, left: subject.ValueId));
        }
    }
}
