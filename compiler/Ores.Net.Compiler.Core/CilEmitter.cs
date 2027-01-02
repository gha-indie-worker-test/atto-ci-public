using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using Ores.Net.Runtime;

namespace Ores.Net.Compiler;

/// <summary>
/// Build-time, metadata-only CIL emitter. Never loads generated assemblies or
/// generates runtime code; compatible with .NET Native AOT and strict trimming.
/// </summary>
public static class CilEmitter
{
    private const int MaxAstNodes = 100_000;
    // The CLR method header stores the maximum evaluation stack depth.
    // Keep this far below the ECMA-335 maximum to bound compiler work.
    private const int MaxEvaluationStack = 256;

    public static void EmitLibrary(Expression program, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(program);
        ArgumentException.ThrowIfNullOrWhiteSpace(outputFile);

        EmitLibraryCore(outputFile, (metadata, bodies) =>
        {
            var methodCode = new BlobBuilder();
            var instructions = new InstructionEncoder(methodCode);
            int maxStack = Write(program, instructions);
            instructions.OpCode(ILOpCode.Ret);
            int bodyOffset = bodies.AddMethodBody(instructions, maxStack: maxStack);
            return (bodyOffset, methodCode, null);
        });
    }

    // Production path: only a verified OresIR function may reach the CIL
    // backend. Each SSA value has a typed i64 local slot, so shared subgraphs
    // and unused instructions have defined, non-exponential execution.
    public static void EmitLibrary(VerifiedIrFunction program, string outputFile)
        => EmitVerifiedLibrary(program, outputFile, "Run");

    // Explicit unsigned ABI; never publish a u64 program through the signed Run entry.
    public static void EmitUnsignedLibrary(VerifiedIrFunction program, string outputFile)
        => EmitVerifiedLibrary(program, outputFile, "RunU64", unsignedResult: true);

    // Distinct static ABI for the closed, experimental Task<int> root profile.
    // The matching native host supplies the statically linked Task/Future entry
    // shim; the compiled producer is ordinary verified i64 CIL, not interpreted.
    public static void EmitTaskI64Library(VerifiedTaskI64Program program, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(program);
        if (program.Handoffs.Count == 0)
            EmitVerifiedLibrary(program.Producer, outputFile, "RunTaskI64Producer");
        else
            EmitVerifiedLibrary(program.Producer, outputFile,
                program.TimerHandoffs == 0 ? "RunTaskI64Step" : "RunTimedTaskI64Step",
                scheduling: program);
    }

    public static void EmitChannelTaskI64Library(VerifiedChannelTaskI64Program plan, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(plan);
        EmitPairedTaskI64(plan.Receiver, plan.Sender, "RunChannelTaskI64Step",
            outputFile, plan.Capacity);
    }

    public static void EmitAsyncIteratorI64Library(VerifiedAsyncIteratorI64Program plan, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(plan);
        EmitPairedTaskI64(plan.Consumer, plan.Producer, "RunAsyncIteratorI64Step",
            outputFile, capacity: null);
    }

    public static void EmitUdpTaskI64Library(VerifiedUdpTaskI64Program plan, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(plan);
        EmitPairedTaskI64(plan.Reader, plan.Child, "RunUdpTaskI64Step", outputFile, capacity: null);
    }

    public static void EmitCriticalTaskI64Library(VerifiedCriticalTaskI64Program plan, string outputFile)
    {
        ArgumentNullException.ThrowIfNull(plan);
        EmitPairedTaskI64(plan.Root, plan.Child, "RunCriticalTaskI64Step", outputFile, capacity: null);
    }

    private static void EmitPairedTaskI64(IReadOnlyList<TaskI64FrameStep> consumer,
        IReadOnlyList<TaskI64FrameStep> producer, string entry, string outputFile, int? capacity)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(outputFile);
        EmitLibraryCore(outputFile, (metadata, bodies) =>
        {
            var code = new BlobBuilder();
            var il = new InstructionEncoder(code, new ControlFlowBuilder());
            int stack = 3;
            MemberReferenceHandle absent = default;
            UserStringHandle absentMessage = default;
            if (consumer.Any(step => step.Return is not null))
            {
                var exception = metadata.AddTypeReference(MetadataTokens.AssemblyReferenceHandle(1),
                    metadata.GetOrAddString("System"), metadata.GetOrAddString("InvalidOperationException"));
                var signature = new BlobBuilder();
                new BlobEncoder(signature).MethodSignature(isInstanceMethod: true).Parameters(1,
                    ret => ret.Void(), parameters => parameters.AddParameter().Type().String());
                absent = metadata.AddMemberReference(exception, metadata.GetOrAddString(".ctor"),
                    metadata.GetOrAddBlob(signature));
                absentMessage = metadata.GetOrAddUserString("Cannot unwrap an exhausted async iterator");
            }

            il.LoadArgument(2);
            il.LoadConstantI8(0);
            il.OpCode(ILOpCode.Stind_i8);
            if (capacity is { } channelCapacity)
            {
                var first = il.DefineLabel();
                il.LoadArgument(0);
                il.LoadConstantI4(-1);
                il.Branch(ILOpCode.Bne_un, first);
                il.LoadConstantI4(channelCapacity);
                il.OpCode(ILOpCode.Ret);
                il.MarkLabel(first);
            }

            void Store(Expression value, int slot)
            {
                il.LoadArgument(1);
                il.LoadConstantI4(slot);
                stack = Math.Max(stack, Write(value, il, frameSlots: true, absent, absentMessage) + 2);
                il.OpCode(ILOpCode.Stelem_i8);
            }

            void EmitFrame(IReadOnlyList<TaskI64FrameStep> steps, int pcBase)
            {
                for (int index = 0; index < steps.Count; index++)
                {
                    var step = steps[index];
                    var next = il.DefineLabel();
                    il.LoadArgument(0);
                    il.LoadConstantI4(pcBase + index);
                    il.Branch(ILOpCode.Bne_un, next);
                    if (step.GuardStores is { } stores)
                        foreach (var store in stores) Store(store.Value, store.Slot);
                    if (step.Value is { } value) Store(value, step.Slot);
                    if (step.Select is { } select)
                    {
                        if (select.Read is { } read) Store(read, RootTaskI64.SelectReadSlot);
                        if (select.Write is { } write) Store(write, RootTaskI64.SelectWriteSlot);
                        if (select.Default is { } fallback) Store(fallback, RootTaskI64.SelectDefaultSlot);
                    }
                    if (step.Return is { } answer)
                    {
                        if (answer.Otherwise is null) Store(answer.Then, 0);
                        else
                        {
                            var otherwise = il.DefineLabel();
                            var ready = il.DefineLabel();
                            foreach (var check in answer.Checks)
                            {
                                LoadFrameSlot(il, check.Slot);
                                il.Branch(check.Done ? ILOpCode.Brfalse : ILOpCode.Brtrue, otherwise);
                            }
                            Store(answer.Then, 0);
                            il.Branch(ILOpCode.Br, ready);
                            il.MarkLabel(otherwise);
                            Store(answer.Otherwise, 0);
                            il.MarkLabel(ready);
                        }
                    }
                    if (step.Operand != 0)
                    {
                        il.LoadArgument(2);
                        il.LoadConstantI8(unchecked((long)step.Operand));
                        il.OpCode(ILOpCode.Stind_i8);
                    }
                    il.LoadConstantI4(step.Kind);
                    il.OpCode(ILOpCode.Ret);
                    il.MarkLabel(next);
                }
            }

            EmitFrame(consumer, 0);
            EmitFrame(producer, RootTaskI64.ChannelSenderPcBase);
            il.LoadConstantI4(-1);
            il.OpCode(ILOpCode.Ret);
            return (bodies.AddMethodBody(il, maxStack: stack), code, null);
        }, entry, taskStep: true, timedTaskStep: true, channelTaskStep: true);
    }

    private static void EmitVerifiedLibrary(VerifiedIrFunction program, string outputFile,
        string entryName, bool unsignedResult = false, VerifiedTaskI64Program? scheduling = null)
    {
        ArgumentNullException.ThrowIfNull(program);
        if (program.ResultType != (unsignedResult ? IrValueType.U64 : IrValueType.I64))
            throw new FormatException("Verified scalar ABI signedness mismatch");
        ArgumentException.ThrowIfNullOrWhiteSpace(outputFile);
        const int maxLocalSlots = 16_384;
        if (program.Instructions.Count > maxLocalSlots)
            throw new FormatException("OresIR CIL local slot budget exceeded");

        EmitLibraryCore(outputFile, (metadata, bodies) =>
        {
            int count = program.Instructions.Count;
            var localsBlob = new BlobBuilder();
            var locals = new BlobEncoder(localsBlob).LocalVariableSignature(count);
            for (int i = 0; i < count; i++)
            {
                if (unsignedResult) locals.AddVariable().Type().UInt64();
                else locals.AddVariable().Type().Int64();
            }
            var localSignature = metadata.AddStandaloneSignature(
                metadata.GetOrAddBlob(localsBlob));

            var methodCode = new BlobBuilder();
            var il = new InstructionEncoder(methodCode,
                scheduling is null ? null : new ControlFlowBuilder());
            int maxStack;
            if (scheduling is null)
            {
                maxStack = WriteVerifiedIr(program, il, metadata);
                il.OpCode(ILOpCode.Ret);
            }
            else maxStack = WriteTaskStep(scheduling, il, metadata);
            int bodyOffset = bodies.AddMethodBody(il, maxStack: maxStack,
                localVariablesSignature: localSignature,
                attributes: MethodBodyAttributes.InitLocals);
            return (bodyOffset, methodCode, localsBlob);
        }, entryName, hostCallIdentity: string.Join(";", program.Instructions
            .Where(op => op.Opcode is IrOpcode.DotnetMathAbsI64 or IrOpcode.DotnetMathMaxI64 or IrOpcode.DotnetMathMinI64 or
                IrOpcode.StrictRem or IrOpcode.StrictMod or IrOpcode.StrictPow)
            .Select(op => op.Opcode.ToString()).Distinct().Order(StringComparer.Ordinal)),
            unsignedResult: unsignedResult, taskStep: scheduling is not null,
            timedTaskStep: scheduling is { TimerHandoffs: > 0 });
    }

    private static int WriteTaskStep(VerifiedTaskI64Program plan, InstructionEncoder il,
        MetadataBuilder metadata)
    {
        int stepCount = plan.Handoffs.Count;
        if (stepCount is < 1 or > RootTaskI64.MaxSuspensionSteps ||
            plan.ValueStep < 0 || plan.ValueStep > stepCount)
            throw new FormatException("Invalid verified Task-i64 activation plan");

        var invalid = il.DefineLabel();
        var afterValue = il.DefineLabel();
        var terminal = il.DefineLabel();

        if (plan.TimerHandoffs != 0)
        {
            il.LoadArgument(2);
            il.LoadConstantI8(0);
            il.OpCode(ILOpCode.Stind_i8);
        }

        // The unsigned comparison rejects a negative PC as well.
        il.LoadArgument(0);
        il.LoadConstantI4(stepCount);
        il.Branch(ILOpCode.Bgt_un, invalid);
        il.LoadArgument(0);
        il.LoadConstantI4(plan.ValueStep);
        il.Branch(ILOpCode.Bne_un, afterValue);

        // The borrowed address exists only during this call. Only its scalar
        // value survives a scheduler handoff.
        il.LoadArgument(1);
        int stack = WriteVerifiedIr(plan.Producer, il, metadata) + 1;
        il.OpCode(ILOpCode.Stind_i8);
        il.MarkLabel(afterValue);

        il.LoadArgument(0);
        il.LoadConstantI4(stepCount);
        il.Branch(ILOpCode.Beq, terminal);
        for (int pc = 0; pc < stepCount; pc++)
        {
            if (plan.Handoffs[pc] is not ulong delay) continue;
            var next = il.DefineLabel();
            il.LoadArgument(0);
            il.LoadConstantI4(pc);
            il.Branch(ILOpCode.Bne_un, next);
            il.LoadArgument(2);
            il.LoadConstantI8(unchecked((long)delay));
            il.OpCode(ILOpCode.Stind_i8);
            il.LoadConstantI4(RootTaskI64.StepSleep);
            il.OpCode(ILOpCode.Ret);
            il.MarkLabel(next);
        }
        il.LoadConstantI4(RootTaskI64.StepCooperate);
        il.OpCode(ILOpCode.Ret);
        il.MarkLabel(terminal);
        il.LoadConstantI4(RootTaskI64.StepComplete);
        il.OpCode(ILOpCode.Ret);
        il.MarkLabel(invalid);
        il.LoadConstantI4(-1);
        il.OpCode(ILOpCode.Ret);
        return Math.Max(2, stack);
    }

    // Experimental CFG entry point. Only a verified function is accepted;
    // the production scalar CLI continues to use straight-line OresIR.
    public static void EmitLibrary(VerifiedCfgFunction program, string outputFile) =>
        CfgCilEmitter.EmitLibrary(program, outputFile);

    // Only parser-checked and independently verified function modules may
    // reach the multi-method emitter; no Reflection.Emit or runtime code load.
    public static void EmitLibrary(VerifiedCfgModule module, string outputFile) =>
        CfgCilEmitter.EmitLibrary(module, outputFile);

    // Until the untrusted 128-backedge safepoint emitter is complete, only a
    // statically bounded, call-free, acyclic verified CFG may reach this
    // explicitly opt-in prototype path. Never silently fall back to the
    // normal (trusted) CFG emitter on an unsafe untrusted graph.
    // This is a compiler admission gate, NOT a hostile-process sandbox.
    public static void EmitLoopFreeUntrustedPrototypeLibrary(
        VerifiedCfgFunction program, string outputFile)
    {
        UntrustedLoopFreeCfgAdmission.Require(program);
        CfgCilEmitter.EmitLibrary(program, outputFile);
    }

    // This separate opt-in path instruments EVERY verified CFG block entry.
    // 128 cheap countdown visits separate slow hard-fuel checks, and 4096
    // visits cause a terminal CIL trap. It cannot suspend or preserve an
    // actor turn across a native stack; keep it out of production paths.
    public static void EmitMeteredUntrustedPrototypeLibrary(
        VerifiedCfgFunction program, string outputFile) =>
        CfgCilEmitter.EmitMeteredUntrustedPrototypeLibrary(program, outputFile);

    /// <summary>
    /// Compiles one linear actor pipe. The library exports its input message,
    /// its stage count and a call that runs the handler of one stage; the host
    /// gives each stage an actor and its mailbox.
    /// </summary>
    public static void EmitActorPipeLibrary(string source, string outputFile)
    {
        var graph = OresStructuredParser.PlanActorPipeV1(source);
        var linked = new System.Text.StringBuilder(graph.HandlerSource);
        linked.Append("fnc actor_pipe_stage(int stage,int payload):int{\n");
        for (int i = 0; i < graph.Stages.Count; i++)
        {
            var stage = graph.Stages[i];
            string input = stage.MessageInput == "bool" ? "payload != 0" : "payload";
            string call = stage.HandlerMethod + "(" + input + ")";
            linked.Append(CultureInfo.InvariantCulture, $"if stage == {i}{{");
            if (stage.MessageOutput == "bool")
                linked.Append("if ").Append(call).Append("{return 1;}return 0;");
            else
                linked.Append("return ").Append(call).Append(';');
            linked.Append("}\n");
        }
        // The runtime invokes this ABI only with indices from the compiled count.
        linked.Append("return 0;}\n");
        linked.Append(CultureInfo.InvariantCulture,
            $"fnc actor_pipe_stage_count():int{{return {graph.Stages.Count};}}\n");
        linked.Append(CultureInfo.InvariantCulture,
            $"fnc main():int{{return {graph.InputMessage};}}\n");

        var module = OresStructuredCfgLowering.LowerModule(linked.ToString());
        foreach (var handler in module.Helpers)
            RequireFiniteActorPipeTurn(handler);

        CfgCilEmitter.EmitLibrary(module, outputFile,
            new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["main"] = "ActorPipeInput",
                ["actor_pipe_stage"] = "ActorPipeStage",
                ["actor_pipe_stage_count"] = "ActorPipeStageCount"
            });
    }

    private static void RequireFiniteActorPipeTurn(VerifiedCfgFunction function)
    {
        var blocks = function.Blocks.ToDictionary(block => block.Name, StringComparer.Ordinal);
        var completed = new Dictionary<string, bool>(StringComparer.Ordinal);
        Visit(function.Entry);

        void Visit(string name)
        {
            if (completed.TryGetValue(name, out bool done))
            {
                if (!done)
                    throw new FormatException(
                        "E_ACTOR_PIPE_TURN_UNBOUNDED: pipeline handlers require acyclic control flow");
                return;
            }

            completed.Add(name, false);
            var block = blocks[name];
            if (block.OverflowTarget is { } overflow)
                Visit(overflow);
            switch (block.Terminator)
            {
                case CfgJump jump:
                    Visit(jump.Target);
                    break;
                case CfgBranch branch:
                    Visit(branch.TrueTarget);
                    Visit(branch.FalseTarget);
                    break;
            }
            completed[name] = true;
        }
    }

    /// <summary>Build actual verified deterministic CIL in memory, with the
    /// same independent module linkage verification as file emission.</summary>
    public static byte[] BuildLibrary(VerifiedCfgModule module) =>
        CfgCilEmitter.BuildLibrary(module);

    private static int WriteVerifiedIr(VerifiedIrFunction program, InstructionEncoder il,
        MetadataBuilder metadata)
    {
        // Only three exact scalar framework signatures are available.
        // Reference assembly lookup is pinned to the existing System.Runtime
        // identity, never dynamic reflection or host object construction.
        MemberReferenceHandle mathAbs = default;
        MemberReferenceHandle mathMax = default;
        MemberReferenceHandle mathMin = default;
        bool hasAbs = program.Instructions.Any(op => op.Opcode == IrOpcode.DotnetMathAbsI64);
        bool hasMax = program.Instructions.Any(op => op.Opcode == IrOpcode.DotnetMathMaxI64);
        bool hasMin = program.Instructions.Any(op => op.Opcode == IrOpcode.DotnetMathMinI64);
        if (hasAbs || hasMax || hasMin)
        {
            var math = metadata.AddTypeReference(
                MetadataTokens.AssemblyReferenceHandle(1),
                metadata.GetOrAddString("System"), metadata.GetOrAddString("Math"));
            if (hasAbs)
            {
                var signature = new BlobBuilder();
                new BlobEncoder(signature).MethodSignature().Parameters(
                    1, result => result.Type().Int64(),
                    parameters => parameters.AddParameter().Type().Int64());
                mathAbs = metadata.AddMemberReference(math,
                    metadata.GetOrAddString("Abs"), metadata.GetOrAddBlob(signature));
            }
            if (hasMax)
            {
                var signature = new BlobBuilder();
                new BlobEncoder(signature).MethodSignature().Parameters(
                    2, result => result.Type().Int64(), parameters =>
                    {
                        parameters.AddParameter().Type().Int64();
                        parameters.AddParameter().Type().Int64();
                    });
                mathMax = metadata.AddMemberReference(math,
                    metadata.GetOrAddString("Max"), metadata.GetOrAddBlob(signature));
            }
            if (hasMin)
            {
                var signature = new BlobBuilder();
                new BlobEncoder(signature).MethodSignature().Parameters(
                    2, result => result.Type().Int64(), parameters =>
                    {
                        parameters.AddParameter().Type().Int64();
                        parameters.AddParameter().Type().Int64();
                    });
                mathMin = metadata.AddMemberReference(math,
                    metadata.GetOrAddString("Min"), metadata.GetOrAddBlob(signature));
            }
        }
        // Named signed-64 Integer.rem/mod/pow: closed static calls into the
        // runtime the AOT host already statically references. One AssemblyRef
        // and TypeRef per module; never reflection or dynamic code loading.
        // Integer.bit_xor stays main's inline CIL xor (IrOpcode.BitXor).
        MemberReferenceHandle strictRem = default;
        MemberReferenceHandle strictMod = default;
        MemberReferenceHandle strictPow = default;
        TypeReferenceHandle strictType = default;
        MemberReferenceHandle StrictCall(string name)
        {
            if (strictType.IsNil)
            {
                var runtimeAssembly = metadata.AddAssemblyReference(
                    metadata.GetOrAddString("Ores.Net.Runtime"),
                    new Version(1, 0, 0, 0), default, default, default, default);
                strictType = metadata.AddTypeReference(runtimeAssembly,
                    metadata.GetOrAddString("Ores.Net.Runtime"),
                    metadata.GetOrAddString("StrictSigned64Arithmetic"));
            }
            var signature = new BlobBuilder();
            new BlobEncoder(signature).MethodSignature().Parameters(2,
                result => result.Type().Int64(), parameters =>
                {
                    parameters.AddParameter().Type().Int64();
                    parameters.AddParameter().Type().Int64();
                });
            return metadata.AddMemberReference(strictType,
                metadata.GetOrAddString(name), metadata.GetOrAddBlob(signature));
        }
        if (program.Instructions.Any(op => op.Opcode == IrOpcode.StrictRem))
            strictRem = StrictCall("Rem");
        if (program.Instructions.Any(op => op.Opcode == IrOpcode.StrictMod))
            strictMod = StrictCall("Mod");
        if (program.Instructions.Any(op => op.Opcode == IrOpcode.StrictPow))
            strictPow = StrictCall("Pow");

        int maxStack = 1;
        foreach (var operation in program.Instructions)
        {
            switch (operation.Opcode)
            {
                case IrOpcode.ConstantI64:
                    il.LoadConstantI8(operation.Constant!.Value);
                    break;
                case IrOpcode.ConstantU64:
                    // ldc.i8 carries an exact 64-bit bit pattern; the local and return
                    // signatures, verifier and operation determine unsigned semantics.
                    il.LoadConstantI8(unchecked((long)operation.UnsignedConstant!.Value));
                    break;
                case IrOpcode.CheckedAddU64:
                case IrOpcode.CheckedSubtractU64:
                case IrOpcode.CheckedMultiplyU64:
                case IrOpcode.CheckedDivideU64:
                    il.LoadLocal(operation.Left!.Value);
                    il.LoadLocal(operation.Right!.Value);
                    il.OpCode(operation.Opcode switch
                    {
                        IrOpcode.CheckedAddU64 => ILOpCode.Add_ovf_un,
                        IrOpcode.CheckedSubtractU64 => ILOpCode.Sub_ovf_un,
                        IrOpcode.CheckedMultiplyU64 => ILOpCode.Mul_ovf_un,
                        IrOpcode.CheckedDivideU64 => ILOpCode.Div_un,
                        _ => throw new FormatException("Unsupported unsigned IR opcode")
                    });
                    maxStack = 2;
                    break;
                case IrOpcode.SignedRemainderLiteral:
                    throw new FormatException("Removed Oreslang operator '%' cannot reach CIL emission");
                case IrOpcode.DotnetMathAbsI64:
                    il.LoadLocal(operation.Left!.Value);
                    il.Call(mathAbs);
                    break;
                case IrOpcode.DotnetMathMinI64:
                    il.LoadLocal(operation.Left!.Value);
                    il.LoadLocal(operation.Right!.Value);
                    il.Call(mathMin);
                    maxStack = 2;
                    break;
                case IrOpcode.DotnetMathMaxI64:
                    il.LoadLocal(operation.Left!.Value);
                    il.LoadLocal(operation.Right!.Value);
                    il.Call(mathMax);
                    maxStack = 2;
                    break;
                case IrOpcode.BitXor:
                    il.LoadLocal(operation.Left!.Value);
                    il.LoadLocal(operation.Right!.Value);
                    il.OpCode(ILOpCode.Xor);
                    maxStack = 2;
                    break;
                case IrOpcode.CheckedAdd:
                case IrOpcode.CheckedSubtract:
                case IrOpcode.CheckedMultiply:
                case IrOpcode.CheckedDivide:
                case IrOpcode.StrictRem:
                case IrOpcode.StrictMod:
                case IrOpcode.StrictPow:
                    il.LoadLocal(operation.Left!.Value);
                    il.LoadLocal(operation.Right!.Value);
                    if (operation.Opcode == IrOpcode.StrictRem)
                        il.Call(strictRem);
                    else if (operation.Opcode == IrOpcode.StrictMod)
                        il.Call(strictMod);
                    else if (operation.Opcode == IrOpcode.StrictPow)
                        il.Call(strictPow);
                    else
                        il.OpCode(operation.Opcode switch
                        {
                            IrOpcode.CheckedAdd => ILOpCode.Add_ovf,
                            IrOpcode.CheckedSubtract => ILOpCode.Sub_ovf,
                            IrOpcode.CheckedMultiply => ILOpCode.Mul_ovf,
                            _ => ILOpCode.Div
                        });
                    maxStack = 2;
                    break;
                default:
                    throw new FormatException("Unsupported verified IR opcode");
            }
            // Evaluation stack is empty between SSA definitions.
            il.StoreLocal(operation.ResultId);
        }
        il.LoadLocal(program.ReturnId);
        return maxStack;
    }

    internal static void EmitLibraryCore(string outputFile,
        Func<MetadataBuilder, MethodBodyStreamEncoder,
            (int BodyOffset, BlobBuilder Code, BlobBuilder? Locals)> buildBody,
        string entryName = "Run",
        string hostCallIdentity = "", bool unsignedResult = false, bool taskStep = false,
        bool timedTaskStep = false, bool channelTaskStep = false)
    {
        var ilStream = new BlobBuilder();
        var bodyStream = new MethodBodyStreamEncoder(ilStream);
        var metadata = new MetadataBuilder();
        // Reserve the exact framework AssemblyRef before verified method bodies
        // are emitted, so host MemberRefs can use the same pinned reference
        // that OresProgram uses for System.Object.
        var runtime = metadata.AddAssemblyReference(
            metadata.GetOrAddString("System.Runtime"),
            new Version(10, 0, 0, 0),
            culture: default,
            publicKeyOrToken: metadata.GetOrAddBlob(
                new byte[] { 0xB0, 0x3F, 0x5F, 0x7F, 0x11, 0xD5, 0x0A, 0x3A }),
            flags: default,
            hashValue: default);
        var (bodyOffset, _, localSignatureBlob) = buildBody(metadata, bodyStream);
        // The finalized method body includes branch fixups and the signature
        // *token*, but the token number is not a fingerprint of its blob.
        // Two programs can have identical IL and signature token 0x11000001
        // while having different typed local signatures. Hash both inputs.
        using var contentHash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        contentHash.AppendData(ilStream.ToArray());
        if (localSignatureBlob is not null)
            contentHash.AppendData(localSignatureBlob.ToArray());
        // Preserve established scalar IDs, but domain-separate the Task ABI:
        // identical producer IL with a different entry symbol is not the same
        // module and must not reuse a scalar module identity in build caches.
        if (unsignedResult)
            contentHash.AppendData(System.Text.Encoding.UTF8.GetBytes("atto-u64-abi-v1"));
        if (entryName != "Run")
            contentHash.AppendData(System.Text.Encoding.UTF8.GetBytes("ores-task-abi-v1\0" + entryName));
        // MemberRef tokens are not sufficient to distinguish similarly shaped
        // CLR calls: e.g. changing Abs to another unary method can preserve
        // identical instruction bytes. MVID must cover imported method identity.
        if (hostCallIdentity.Length > 0)
            contentHash.AppendData(System.Text.Encoding.UTF8.GetBytes(
                "attolang-dotnet-host-v0:" + hostCallIdentity));
        byte[] hash = contentHash.GetHashAndReset();
        var moduleId = new Guid(hash.AsSpan(0, 16));
        metadata.AddModule(
            generation: 0,
            moduleName: metadata.GetOrAddString("OresGenerated.dll"),
            mvid: metadata.GetOrAddGuid(moduleId),
            encId: default,
            encBaseId: default);
        metadata.AddAssembly(
            metadata.GetOrAddString("OresGenerated"),
            new Version(1, 0, 0, 0),
            culture: default,
            publicKey: default,
            flags: default,
            hashAlgorithm: System.Reflection.AssemblyHashAlgorithm.None);

        var systemObject = metadata.AddTypeReference(
            runtime,
            metadata.GetOrAddString("System"),
            metadata.GetOrAddString("Object"));

        var signature = new BlobBuilder();
        new BlobEncoder(signature).MethodSignature().Parameters(
            timedTaskStep ? 3 : taskStep ? 2 : 0,
            returnType =>
            {
                if (taskStep) returnType.Type().Int32();
                else if (unsignedResult) returnType.Type().UInt64();
                else returnType.Type().Int64();
            },
            parameters =>
            {
                if (!taskStep) return;
                parameters.AddParameter().Type().Int32();
                if (channelTaskStep) parameters.AddParameter().Type().SZArray().Int64();
                else parameters.AddParameter().Type(isByRef: true).Int64();
                if (timedTaskStep)
                    parameters.AddParameter().Type(isByRef: true).UInt64();
            });

        // Method and type tables are ordered deliberately: <Module> owns zero
        // methods, and the public static OresProgram owns method row #1.
        var run = metadata.AddMethodDefinition(
            MethodAttributes.Public | MethodAttributes.Static | MethodAttributes.HideBySig,
            MethodImplAttributes.IL,
            metadata.GetOrAddString(entryName),
            metadata.GetOrAddBlob(signature),
            bodyOffset,
            MetadataTokens.ParameterHandle(1));

        if (taskStep)
        {
            metadata.AddParameter(ParameterAttributes.None, metadata.GetOrAddString("pc"), 1);
            metadata.AddParameter(ParameterAttributes.None, metadata.GetOrAddString(channelTaskStep ? "slots" : "slot"), 2);
            if (timedTaskStep)
                metadata.AddParameter(ParameterAttributes.Out, metadata.GetOrAddString(channelTaskStep ? "operand" : "nanoseconds"), 3);
        }
        metadata.AddTypeDefinition(
            default, default, metadata.GetOrAddString("<Module>"),
            default, MetadataTokens.FieldDefinitionHandle(1), run);
        metadata.AddTypeDefinition(
            TypeAttributes.Public | TypeAttributes.Abstract | TypeAttributes.Sealed |
            TypeAttributes.Class | TypeAttributes.BeforeFieldInit,
            metadata.GetOrAddString("Oreslang.Generated"),
            metadata.GetOrAddString("OresProgram"),
            systemObject,
            MetadataTokens.FieldDefinitionHandle(1),
            run);

        var pe = new ManagedPEBuilder(
            new PEHeaderBuilder(imageCharacteristics:
                Characteristics.ExecutableImage | Characteristics.Dll),
            new MetadataRootBuilder(metadata),
            ilStream,
            strongNameSignatureSize: 0,
            flags: CorFlags.ILOnly,
            deterministicIdProvider: DeterministicImageId);
        var peBytes = new BlobBuilder();
        pe.Serialize(peBytes);

        CilArtifactPublisher.Publish(outputFile, peBytes.ToArray());
    }

    // Experimental multi-method Native AOT assembly. MethodDef handles are
    // reserved before body emission so statically resolved calls target only
    // verified methods in this exact module, never reflection/dynamic code.
    internal static byte[] BuildLibraryModuleCore(
        VerifiedCfgModule module,
        Func<VerifiedCfgFunction, MetadataBuilder, MethodBodyStreamEncoder,
            IReadOnlyDictionary<string, MethodDefinitionHandle>, CfgGuestResultEmitter?,
            (int BodyOffset, BlobBuilder Code, BlobBuilder? Locals)> buildBody,
        IReadOnlyDictionary<string, string>? exportedNames = null)
    {
        ArgumentNullException.ThrowIfNull(module);
        var methods = new[] { module.Main }.Concat(module.Helpers).ToArray();
        if (methods.Length is < 1 or > 65 || methods[0].Name != "main" ||
            methods[0].ResultType != IrValueType.I64 ||
            methods[0].Parameters.Count != 0)
            throw new FormatException("Invalid verified CFG module entry signature");

        var handles = new Dictionary<string, MethodDefinitionHandle>(
            StringComparer.Ordinal);
        for (int i = 0; i < methods.Length; i++)
        {
            if (!handles.TryAdd(methods[i].Name, MetadataTokens.MethodDefinitionHandle(i + 1)))
                throw new FormatException("Duplicate CFG method definition");
        }

        // Independently link-check the entire module before emitting even
        // one method body. An individually verified CFG's call signatures
        // could otherwise disagree with the MethodDefs actually packaged
        // alongside it by a future front end.
        ValidateStaticModuleLinkage(methods, handles);

        var ilStream = new BlobBuilder();
        var bodyStream = new MethodBodyStreamEncoder(ilStream);
        var metadata = new MetadataBuilder();
        var runtime = metadata.AddAssemblyReference(
            metadata.GetOrAddString("System.Runtime"),
            new Version(10, 0, 0, 0), default,
            metadata.GetOrAddBlob(new byte[] { 0xB0, 0x3F, 0x5F, 0x7F, 0x11, 0xD5, 0x0A, 0x3A }),
            default, default);
        var guest = methods.Any(CfgGuestResultEmitter.Uses) ? new CfgGuestResultEmitter(metadata, runtime) : null;
        var bodies = new List<(int Offset, BlobBuilder? Locals)>();
        long instructions = 0;
        foreach (var method in methods)
        {
            instructions += method.Blocks.Sum(b => b.Parameters.Count + b.Instructions.Count);
            if (instructions > 100_000)
                throw new FormatException("CFG module total instruction budget exceeded");
            var (offset, _, locals) = buildBody(method, metadata, bodyStream, handles, guest);
            bodies.Add((offset, locals));
        }
        if (ilStream.Count > 8 * 1024 * 1024)
            throw new FormatException("CFG module emitted CIL byte budget exceeded");

        var signatureBlobs = new List<BlobBuilder>();
        foreach (var method in methods)
        {
            var blob = new BlobBuilder();
            new BlobEncoder(blob).MethodSignature().Parameters(
                method.Parameters.Count,
                returnType =>
                {
                    if (method.ResultType == IrValueType.I64) returnType.Type().Int64();
                    else if (method.ResultType == IrValueType.Bool) returnType.Type().Boolean();
                    else if (method.ResultType == IrValueType.Void) returnType.Void();
                    else if (method.ResultType == IrValueType.OptionI64)
                        returnType.Type().Type(CfgCilEmitter.OptionResultType, isValueType: true);
                    else if (guest is not null) guest.Encode(returnType.Type(), method.ResultType);
                    else throw new FormatException("Unsupported CIL method result");
                },
                parameters =>
                {
                    foreach (var parameter in method.Parameters)
                    {
                        var encoded = parameters.AddParameter().Type();
                        if (parameter == IrValueType.I64) encoded.Int64();
                        else if (parameter == IrValueType.Bool) encoded.Boolean();
                        else if (guest is not null) guest.Encode(encoded, parameter);
                        else throw new FormatException("Unsupported CIL method parameter");
                    }
                });
            signatureBlobs.Add(blob);
        }

        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(ilStream.ToArray());
        foreach (var entry in bodies)
            if (entry.Locals is not null) hash.AppendData(entry.Locals.ToArray());
        foreach (var signature in signatureBlobs)
            hash.AppendData(signature.ToArray());
        // The MVID must also change when a method is renamed but its body
        // and signature stay byte-for-byte identical.
        foreach (var method in methods)
        {
            hash.AppendData(System.Text.Encoding.UTF8.GetBytes(method.Name + "\0"));
            foreach (var op in method.Blocks.SelectMany(block => block.Instructions))
            {
                if (op.TextOperand is not string literal) continue;
                byte[] literalBytes = System.Text.Encoding.UTF8.GetBytes(literal);
                var length = new BlobBuilder();
                length.WriteInt32(literalBytes.Length);
                hash.AppendData(length.ToArray());
                hash.AppendData(literalBytes);
            }
        }
        // Preserve existing identities for modules without host calls. Include
        // method position and exact member sequence for host-capable modules.
        foreach (var method in methods)
        {
            var identity = CfgCilEmitter.HostCallIdentity(method);
            if (identity.Length != 0)
                hash.AppendData(System.Text.Encoding.UTF8.GetBytes(
                    "atto-cfg-dotnet-host-v1\0" + method.Name + "\0" + identity + "\0"));
        }
        // Exported names are part of the library's public surface.
        if (exportedNames is not null)
            foreach (var method in methods)
                if (exportedNames.TryGetValue(method.Name, out var exported))
                    hash.AppendData(System.Text.Encoding.UTF8.GetBytes(
                        "atto-cfg-export-v1\0" + method.Name + "\0" + exported + "\0"));
        var mvid = new Guid(hash.GetHashAndReset().AsSpan(0, 16));
        metadata.AddModule(0, metadata.GetOrAddString("OresGenerated.dll"),
            metadata.GetOrAddGuid(mvid), default, default);
        metadata.AddAssembly(metadata.GetOrAddString("OresGenerated"),
            new Version(1, 0, 0, 0), default, default, default,
            System.Reflection.AssemblyHashAlgorithm.None);
        var systemObject = metadata.AddTypeReference(runtime,
            metadata.GetOrAddString("System"), metadata.GetOrAddString("Object"));

        // Explicit Param rows are essential for stable method-local argument
        // metadata. Each MethodDef.ParamList points to the first row owned by
        // that method (or the next row for a zero-argument method). Parameter
        // *types* remain authoritative in the already verified signature.
        int nextParameterRow = 1;
        for (int i = 0; i < methods.Length; i++)
        {
            string? export = i == 0 ? "Run" : null;
            if (exportedNames is not null) exportedNames.TryGetValue(methods[i].Name, out export);
            var handle = metadata.AddMethodDefinition(
                (export is null ? MethodAttributes.Private : MethodAttributes.Public) |
                    MethodAttributes.Static | MethodAttributes.HideBySig,
                MethodImplAttributes.IL,
                metadata.GetOrAddString(export ?? "helper_" + methods[i].Name),
                metadata.GetOrAddBlob(signatureBlobs[i]),
                bodies[i].Offset, MetadataTokens.ParameterHandle(nextParameterRow));
            if (handle != handles[methods[i].Name])
                throw new FormatException("CFG method table token mismatch");
            for (int argument = 0; argument < methods[i].Parameters.Count; argument++)
            {
                metadata.AddParameter(ParameterAttributes.None,
                    metadata.GetOrAddString("arg" + argument), argument + 1);
                nextParameterRow++;
            }
        }

        var run = handles["main"];
        metadata.AddTypeDefinition(default, default,
            metadata.GetOrAddString("<Module>"), default,
            MetadataTokens.FieldDefinitionHandle(1), run);
        metadata.AddTypeDefinition(
            TypeAttributes.Public | TypeAttributes.Abstract | TypeAttributes.Sealed |
            TypeAttributes.Class | TypeAttributes.BeforeFieldInit,
            metadata.GetOrAddString("Oreslang.Generated"),
            metadata.GetOrAddString("OresProgram"), systemObject,
            MetadataTokens.FieldDefinitionHandle(1), run);
        if (methods.Any(CfgCilEmitter.UsesOptionResult))
            CfgCilEmitter.DefineOptionResult(metadata, runtime, methods.Length);
        var pe = new ManagedPEBuilder(
            new PEHeaderBuilder(imageCharacteristics:
                Characteristics.ExecutableImage | Characteristics.Dll),
            new MetadataRootBuilder(metadata), ilStream,
            strongNameSignatureSize: 0, flags: CorFlags.ILOnly,
            deterministicIdProvider: DeterministicImageId);
        var bytes = new BlobBuilder();
        pe.Serialize(bytes);
        return bytes.ToArray();
    }

    internal static void PublishLibraryBytes(string outputFile,byte[] bytes)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(outputFile);
        CilArtifactPublisher.Publish(outputFile, bytes);
    }

    // This second gate cross-checks actual module member signatures after
    // SSA verification. Calls must be intra-module, precisely typed, and
    // acyclic; helpers may only call earlier helpers. The entry may call any
    // helper, but helpers can never call main.
    private static void ValidateStaticModuleLinkage(
        IReadOnlyList<VerifiedCfgFunction> methods,
        IReadOnlyDictionary<string, MethodDefinitionHandle> handles)
    {
        var positions = new Dictionary<string, int>(StringComparer.Ordinal);
        for (int index = 0; index < methods.Count; index++)
            if (!positions.TryAdd(methods[index].Name, index))
                throw new FormatException("Duplicate CFG method definition");

        long definitions = 0;
        for (int index = 0; index < methods.Count; index++)
        {
            var caller = methods[index];
            int count = caller.Blocks.Sum(b => b.Parameters.Count + b.Instructions.Count);
            definitions += count;
            if (definitions > 100_000 ||
                (count == 0 && caller.ResultType != IrValueType.Void) ||
                count > OresCfgVerifier.MaxValues)
                throw new FormatException("CFG module SSA budget exceeded");

            // SSA IDs have already been checked for uniqueness and density
            // by the per-function verifier. Repeat type admission here to
            // ensure call operands match the actual packaged MethodDef.
            var valueTypes = new IrValueType[count];
            foreach (var block in caller.Blocks)
            {
                foreach (var parameter in block.Parameters)
                    valueTypes[parameter.Id] = parameter.Type;
                foreach (var op in block.Instructions)
                    valueTypes[op.ResultId] = op.Type;
            }

            foreach (var op in caller.Blocks.SelectMany(b => b.Instructions))
            {
                if (op.Opcode is not (CfgOpcode.Call or CfgOpcode.CallVoid or CfgOpcode.TrapCall)) continue;
                if (op.Target is null || op.Arguments is null ||
                    !positions.TryGetValue(op.Target, out int targetIndex) ||
                    !handles.ContainsKey(op.Target) ||
                    targetIndex == 0 ||
                    (index != 0 && targetIndex >= index))
                    throw new FormatException("Unlinked or cyclic CFG static call");
                var callee = methods[targetIndex];
                var returned = op.Opcode == CfgOpcode.CallVoid ? IrValueType.Void : op.Type;
                if (returned != callee.ResultType ||
                    op.Arguments.Count != callee.Parameters.Count)
                    throw new FormatException("CFG MethodDef call signature mismatch");
                for (int argument = 0; argument < op.Arguments.Count; argument++)
                {
                    int operandId = op.Arguments[argument];
                    if (operandId < 0 || operandId >= count ||
                        valueTypes[operandId] != callee.Parameters[argument])
                        throw new FormatException("CFG MethodDef argument type mismatch");
                }
            }
        }
    }

    // Without an explicit provider PEBuilder creates a time-based COFF stamp,
    // even when the metadata MVID is stable. Hash the entire pre-stamped
    // content to produce a reproducible native-toolchain input.
    private static BlobContentId DeterministicImageId(IEnumerable<Blob> blobs)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var blob in blobs)
            hash.AppendData(blob.GetBytes().AsSpan());
        return BlobContentId.FromHash(hash.GetHashAndReset());
    }

    private readonly record struct Pending(Expression Node, bool EmitOperator, bool Discard = false);

    // A flat expression such as a+b+c+... may create thousands of AST nodes,
    // even with shallow source nesting. Traversal MUST NOT recurse on the CLR
    // call stack. Emit exact postorder CIL and track its evaluation stack.
    private static void LoadFrameSlot(InstructionEncoder il, int slot)
    {
        il.LoadArgument(1);
        il.LoadConstantI4(slot);
        il.OpCode(ILOpCode.Ldelem_i8);
    }

    private static int Write(Expression root, InstructionEncoder il, bool frameSlots = false,
        MemberReferenceHandle exhaustedIterator = default, UserStringHandle exhaustedMessage = default)
    {
        var pending = new Stack<Pending>();
        pending.Push(new Pending(root, false));
        int nodes = 0;
        int evaluationDepth = 0;
        int maximum = 0;

        while (pending.Count > 0)
        {
            var work = pending.Pop();
            if (work.Discard)
            {
                if (evaluationDepth < 1)
                    throw new FormatException("Invalid CIL discard stack");
                il.OpCode(ILOpCode.Pop);
                evaluationDepth--;
            }
            else if (work.EmitOperator)
            {
                if (evaluationDepth < 2)
                    throw new FormatException("Invalid CIL operator stack");
                var opcode = work.Node switch
                {
                    Unary { Operator: '-' } => ILOpCode.Sub_ovf,
                    Binary { Operator: '+' } => ILOpCode.Add_ovf,
                    Binary { Operator: '-' } => ILOpCode.Sub_ovf,
                    Binary { Operator: '*' } => ILOpCode.Mul_ovf,
                    Binary { Operator: '/' } => ILOpCode.Div,
                    NamedBitXor => ILOpCode.Xor,
                    _ => throw new FormatException("Invalid CIL operator")
                };
                il.OpCode(opcode);
                evaluationDepth--;
            }
            else
            {
                if (++nodes > MaxAstNodes)
                    throw new FormatException("AST budget exceeded");

                switch (work.Node)
                {
                    case Literal literal:
                        il.LoadConstantI8(literal.Value);
                        evaluationDepth++;
                        break;
                    case ScalarPatternSlot frame when frameSlots &&
                        frame.Id is > 0 and <= RootTaskI64.MaxSuspensionSteps:
                        LoadFrameSlot(il, frame.Id);
                        maximum = Math.Max(maximum, evaluationDepth + 2);
                        evaluationDepth++;
                        break;
                    case IteratorValueSlot frame when !exhaustedIterator.IsNil &&
                        frame.Id is > 0 and < RootTaskI64.MaxSuspensionSteps:
                    {
                        var present = il.DefineLabel();
                        LoadFrameSlot(il, frame.Id + 1);
                        il.Branch(ILOpCode.Brfalse, present);
                        il.LoadString(exhaustedMessage);
                        il.OpCode(ILOpCode.Newobj);
                        il.Token(exhaustedIterator);
                        il.OpCode(ILOpCode.Throw);
                        il.MarkLabel(present);
                        LoadFrameSlot(il, frame.Id);
                        maximum = Math.Max(maximum, evaluationDepth + 2);
                        evaluationDepth++;
                        break;
                    }
                    case Unary { Operator: '+' } unary:
                        pending.Push(new Pending(unary.Value, false));
                        break;
                    case Unary { Operator: '-' } unary:
                        il.LoadConstantI8(0);
                        evaluationDepth++;
                        pending.Push(new Pending(unary, true));
                        pending.Push(new Pending(unary.Value, false));
                        break;
                    case EntryScalarProjection projection:
                        // key: first, second, pop; value: first, pop, second.
                        // Both are evaluated once, left-to-right.
                        if (projection.SelectKey)
                        {
                            pending.Push(new Pending(projection, false, true));
                            pending.Push(new Pending(projection.Second, false));
                        }
                        else
                        {
                            pending.Push(new Pending(projection.Second, false));
                            pending.Push(new Pending(projection, false, true));
                        }
                        pending.Push(new Pending(projection.First, false));
                        break;
                    case NamedBitXor bitXor:
                        pending.Push(new Pending(bitXor, true));
                        pending.Push(new Pending(bitXor.Right, false));
                        pending.Push(new Pending(bitXor.Left, false));
                        break;
                    case Binary binary when binary.Operator is '+' or '-' or '*' or '/':
                        pending.Push(new Pending(binary, true));
                        pending.Push(new Pending(binary.Right, false));
                        pending.Push(new Pending(binary.Left, false));
                        break;
                    default:
                        throw new FormatException("Unsupported AST expression");
                }
            }
            maximum = Math.Max(maximum, evaluationDepth);
            if (maximum > MaxEvaluationStack)
                throw new FormatException("CIL evaluation stack budget exceeded");
        }

        if (evaluationDepth != 1 || maximum < 1)
            throw new FormatException("Invalid final CIL stack");
        return maximum;
    }
}
