using Mono.Cecil;
using Mono.Cecil.Cil;
using Ores.Net.Compiler;
using Ores.Net.Runtime;

if (args.Length == 1 && args[0] == "--prelude-widths")
{
    PreludeWidthTests.Run();
    Console.WriteLine("NET_PRELUDE_WIDTHS_PASS");
    return;
}

// Focused host qualification; does not replace the full suite or guest gates.
if (args is ["--finite-ontology-host-v1"])
{
    FiniteOntologyTests.Run();
    Console.WriteLine("NET_FINITE_ONTOLOGY_FOCUSED_HOST_PASS");
    return;
}
if (args.Length == 1 && args[0] == "--dotnet-host-import")
{
    DotnetHostImportTests.Run();
    Console.WriteLine("NET_DOTNET_HOST_IMPORT_PASS");
    return;
}

if (args.Length == 2 && args[0] == "--electrical-dimensions-cil")
{
    ElectricalDimensionsCilTests.Run(args[1]);
    return;
}

if (args is ["--event-sourced-actors"])
{
    EventSourcedActorTests.Run();
    return;
}
if (args is ["--durable-keyed-actors"])
{
    AttoDurableKeyedActorsChecks.Run();
    return;
}
if (args is ["--actor-pump-combination"])
{
    ActorPumpCombinationSelfTest.Run();
    return;
}

if (args is ["--actor-turn-select-fence"])
{
    ActorTurnSelectFenceSelfTest.Run();
    return;
}

if (args.Length == 1 && args[0] == "--supervisor-terminal-host-only")
{
    VmIsolateHostTests.RunSupervisorTerminalChecks();
    ActorAwaitSourceTests.Run();
    return;
}

if (args is ["--par-filesession-denial"])
{
    ParFileSessionDenialTests.Run();
    return;
}

if (args is ["--temporal-rank-guard-chain"])
{
    StructuredSourceTests.RunTemporalRankGuardChain();
    Console.WriteLine("NET_TEMPORAL_RANK_GUARD_CHAIN_PASS");
    return;
}

if (args is ["--temporal-rank-mut"])
{
    StructuredSourceTests.RunTemporalRankMut();
    Console.WriteLine("NET_TEMPORAL_RANK_MUT_ADMISSION_PASS");
    return;
}

if (args is ["--interfaces"])
{
    OwnedNominalInterfaceTests.Run();
    OwnedNominalParameterOrderTests.Run();
    OwnedNominalGenericTests.Run();
    OwnedNominalPairTests.Run();
    OwnedNominalErrorClassTests.Run();
    OwnedNominalNamespaceImportTests.Run();
    SharedLibraryImportTests.Run();
    OwnedNominalExtensionTests.Run();
    return;
}
if (args is ["--lambdas"])
{
    OwnedNominalLambdaTests.Run();
    return;
}
if (args is ["--inverted"])
{
    OwnedNominalInvertedTests.Run();
    return;
}
if (args is ["--double"])
{
    OwnedNominalDoubleTests.Run();
    return;
}
if (args is ["--owned-nominal-arrows"])
{
    OwnedNominalArrowTests.Run();
    Console.WriteLine("NET_OWNED_NOMINAL_ARROWS_PASS");
    return;
}
if (args is ["--owned-nominal-received-mail"])
{
    OwnedNominalReceivedMailTests.Run();
    OwnedNominalUnusedResultTests.Run();
    Console.WriteLine("NET_OWNED_NOMINAL_RECEIVED_MAIL_PASS");
    return;
}
if (args is ["--owned-nominal-call-site-ownership"])
{
    OwnedNominalCallSiteOwnershipTests.Run();
    Console.WriteLine("NET_OWNED_NOMINAL_CALL_SITE_OWNERSHIP_PASS");
    return;
}
if (args is ["--integer-div-trunc"])
{
    IntegerDivTruncTests.Run();
    Console.WriteLine("NET_INTEGER_DIV_TRUNC_PASS");
    return;
}

if (args is ["--strict-i64"])
{
    StrictI64ProofTests.Run();
    return;
}

if (args.Length == 2 && args[0] == "--incremental-declaration-identity")
{
    IncrementalDeclarationIdentityTests.Run(args[1]);
    return;
}

if (args.Length == 2 && args[0] == "--frozen-cil-cache-guests")
{
    FrozenDependencyGraphSelfTest.EmitCilCacheGuests(args[1]);
    Console.WriteLine("NET_FROZEN_CIL_CACHE_EQUIVALENCE_PASS");
    return;
}

if (args is ["--reserved-names"])
{
    OwnedNominalReservedNameTests.Run();
    return;
}

if (args.Length == 1 && args[0] == "--protocol-actors")
{
    OwnedNominalProtocolTests.Run();
    return;
}
if (args.Length == 1 && args[0] == "--actor-owned-pair")
{
    ActorOwnedPairV1SelfTest.Run();
    return;
}

if (args.Length == 1 && args[0] == "--inverted-f64-layout")
{
    NativeInvertedF64LayoutPlanV1Tests.Run();
    return;
}

if (args.Length == 1 && args[0] == "--index-cfg-evidence")
{
    StaticFactsV0Tests.Run();
    const string chain = "fnc increment(int input): int { return input + 1; }\nfnc twice(int input): int { return input + input; }\nfnc main(): int { return twice(increment(10)); }\n";
    const string branch = "fnc main():int{if true{return 42;}else{return 7;}}";
    Console.WriteLine("CFG_RECEIPT " + IndexCfgV1.Emit(chain, "src/scalar_chain.atto"));
    Console.WriteLine("CFG_RECEIPT " + IndexCfgV1.Emit(branch, "src/branch.atto"));
    Console.WriteLine("NET_CFG_EVIDENCE_FOCUSED_PASS");
    return;
}

if (args.Length == 1 && args[0] == "--empty-local-products")
{
    StructuredCfgLoweringTests.RunEmptyLocalProducts();
    return;
}

if (args.Length == 1 && args[0] == "--fixed-match-locals")
{
    StructuredCfgLoweringTests.RunFixedMatchLocals();
    StructuredCfgLoweringTests.RunPatternMembership();
    return;
}

if (args.Length == 1 && args[0] == "--stored-pair")
{
    StructuredCfgLoweringTests.RunStoredPair();
    return;
}

if (args.Length == 1 && args[0] == "--grouped-spawn-admission")
{
    foreach (string expression in new[] {
        "spawn Worker()", "spawn Worker() with {}",
        "spawn Worker() with { schedule { max_parallelism = 2; } }",
        "spawn Worker() with { resources { heap_size = 1024; } }",
        "spawn Worker() with { init { seed = 42; } }",
        "spawn Worker() /* trivia */ with { init {} }"
    })
    {
        string source = "fnc main():int{return " + expression + ";}";
        // Grouped options currently encounter the existing lexical with guard
        // before expression parsing. Preserve that guard and its exact location.
        bool grouped = expression.Contains("with {", StringComparison.Ordinal);
        string diagnostic = grouped ? "WITH_BACKEND_UNSUPPORTED" : "E_SPAWN_OPTIONS_UNSUPPORTED";
        int at = grouped ? source.IndexOf('{', source.IndexOf("with {", StringComparison.Ordinal))
            : source.IndexOf("spawn", StringComparison.Ordinal);
        string offset = $"offset {at}";
        foreach (Action parse in new Action[] {
            () => OresParser.Parse(source), () => OresStructuredParser.Parse(source)
        })
        {
            try { parse(); }
            catch (FormatException error) when (error.Message.Contains(diagnostic, StringComparison.Ordinal)
                    && error.Message.Contains(offset, StringComparison.Ordinal)) { continue; }
            throw new Exception("grouped spawn was not rejected: " + source);
        }
    }
    _ = OresParser.Parse("fnc main():int{return 42;} // spawn Worker() with {}");
    _ = OresStructuredParser.Parse("fnc main():int{return 42;} // spawn Worker() with {}");
    Console.WriteLine("NET_GROUPED_SPAWN_ADMISSION_PASS 12 denials, 2 scalar controls");
    return;
}

if (args.Length == 1 && args[0] == "--unicode-identifiers")
{
    StructuredCfgLoweringTests.RunUnicodeIdentifierNegation();
    Console.WriteLine("UNICODE_STRUCTURED_CFG_CIL_PASS");
    return;
}

if (args.Length == 1 && args[0] == "--aggregate-factories")
{
    HeapContainerSourceBoundaryTests.Run();
    Console.WriteLine("AGGREGATE_FACTORY_CIL_BOUNDARIES_PASS");
    return;
}

if (args.Length == 1 && args[0] == "--directional-value-pipe")
{
    CriticalSuspendsBoundaryTests.Run();
    DirectionalValuePipeStructuredTests.Run();
    Console.WriteLine("DIRECTIONAL_VALUE_PIPE_AND_EFFECT_BOUNDARY_PASS");
    return;
}

if (args.Length == 1 && args[0] == "--explicit-ternary-arms")
{
    StructuredSourceTests.RunExplicitTernaryArms();
    StructuredCfgLoweringTests.RunExplicitTernaryArms();
    Console.WriteLine("EXPLICIT_TERNARY_ARMS_PASS: parser negatives and typed CFG/CIL");
    return;
}

if (args.Length == 1 && args[0] == "--static-select-admission")
{
    StaticSelectAdmissionTests.Run();
    Console.WriteLine("NET_STATIC_SELECT_ADMISSION_PASS");
    return;
}

if (args.Length == 1 && args[0] == "--attached-struct-target")
{
    AttachedStructTargetTests.Run();
    return;
}

// Focused state-alias diagnostics, not general guest/AOT certification.
if (args.Length == 1 && args[0] == "--declared-state-intrinsics")
{
    DeclaredActorCounterV2Tests.Run();
    Console.WriteLine("NET_DECLARED_STATE_INTRINSICS_FOCUSED_PASS; NOT_GENERAL_GUEST_OR_NATIVEAOT_CERTIFICATION");
    return;
}

if (args.Length == 1 && args[0] == "--unsigned-ir")
{
    UnsignedIrCilTests.Run();
    Console.WriteLine("UNSIGNED_IR_CIL_METADATA_PASS (not native guest execution)");
    return;
}

SuiteLedger.Run("ReturnFirstBeginParityTests.Run", () => ReturnFirstBeginParityTests.Run());
SuiteLedger.Run("UnsignedIrCilTests.Run", () => UnsignedIrCilTests.Run());
SuiteLedger.Run("ScalarIdentityCastBootstrapTests.Run", () => ScalarIdentityCastBootstrapTests.Run());
SuiteLedger.Run("PinnedScalarCilArtifactSelfTest.Run", () => PinnedScalarCilArtifactSelfTest.Run());
SuiteLedger.Run("CilArtifactPublicationSelfTest.Run", () => CilArtifactPublicationSelfTest.Run());
SuiteLedger.Run("AttachedStructTargetTests.Run", () => AttachedStructTargetTests.Run());
SuiteLedger.Run("DisjointFieldPlaceAdmissionTests.Run", () => DisjointFieldPlaceAdmissionTests.Run()); // reject-only; never guest parity
SuiteLedger.Run("WasmtimeTenantAdmissionTests.Run", () => WasmtimeTenantAdmissionTests.Run()); // fail-closed untrusted guest admission (no Wasmtime execution claimed)
SuiteLedger.Run("WasmtimeGuestManifestV1Tests.Run", () => WasmtimeGuestManifestV1Tests.Run()); // design-only guest ABI v1 capability manifest rules
SuiteLedger.Run("ReadonlyShapeProjectionV1Tests.Run", () => ReadonlyShapeProjectionV1Tests.Run());
SuiteLedger.Run("NativeSourceIdentityV1SelfTest.Run", () => NativeSourceIdentityV1SelfTest.Run());
SuiteLedger.Run("ActorTypedReplySlotsSelfTest.Run", () => ActorTypedReplySlotsSelfTest.Run()); // NativeAOT-safe host ledger, NOT guest request() lowering
SuiteLedger.Run("ActorSlabHeapSelfTest.Run", () => ActorSlabHeapSelfTest.Run()); // 32-bit actor slab heap; golden shared with LLVM and rs/wasm
SuiteLedger.Run("DeclaredActorReceiveSyntaxTests.Run", () => DeclaredActorReceiveSyntaxTests.Run());
SuiteLedger.Run("AttoCallableLanguageVersionTests.Run", () => AttoCallableLanguageVersionTests.Run());
SuiteLedger.Run("MtdReceiverAdmissionTests.Run", () => MtdReceiverAdmissionTests.Run());
SuiteLedger.Run("StructuredReceiverMethodTests.Run", () => StructuredReceiverMethodTests.Run());
SuiteLedger.Run("ActorForwardNamespaceAdmissionTests.Run", () => ActorForwardNamespaceAdmissionTests.Run());

static void Require(bool value, string why)
{
    if (!value) throw new Exception("FAILED: " + why);
}

static void Reject(Action action, string why)
{
    try { action(); }
    catch (FormatException) { return; }
    throw new Exception("Expected parser rejection: " + why);
}

static void RejectDiagnostic(Action action, string diagnostic, string why)
{
    try { action(); }
    catch (FormatException ex) when
        (ex.Message.Contains(diagnostic, StringComparison.OrdinalIgnoreCase)) { return; }
    throw new Exception("Expected parser rejection with diagnostic '" + diagnostic + "': " + why);
}

static void InvalidSend(Action action, string why)
{
    try { action(); }
    catch (InvalidOperationException) { return; }
    throw new Exception("Expected mailbox rejection: " + why);
}

// Host-only contract. This is not proof of compiler-injected untrusted CIL.
AmortizedCooperationQuantumTests.Run();
UntrustedLoopFreeCfgAdmissionTests.Run();
// Independent verified source->CIL trap-only checkpoint proof (not actor cooperation).
UntrustedMeteredCfgTests.Run();
// Reconcile legacy PR #183 onto current main: both .NET source parsers
// already deny raw ESC/DEL before comment/string parsing. Test the
// rejection without overwriting the newer main validation logic.
foreach (char terminalControl in new[] { '\u001b', '\u007f' })
{
    string embedded = "fnc main():int{/*" + terminalControl + "*/return 42;}";
    string trailing = "fnc main():int{return 42;} //" + terminalControl;
    int embeddedOffset = embedded.IndexOf(terminalControl);
    int trailingOffset = trailing.IndexOf(terminalControl);
    Require(embeddedOffset > 0 && trailingOffset > 0, "control offset must exist");
    RejectDiagnostic(() => OresParser.Parse(embedded),
        $"terminal control at offset {embeddedOffset}", "scalar embedded control offset");
    RejectDiagnostic(() => OresParser.Parse(trailing),
        $"terminal control at offset {trailingOffset}", "scalar trailing control offset");
    RejectDiagnostic(() => OresStructuredParser.Parse(embedded),
        $"terminal control at offset {embeddedOffset}", "structured embedded control offset");
    RejectDiagnostic(() => OresStructuredParser.Parse(trailing),
        $"terminal control at offset {trailingOffset}", "structured trailing control offset");

    // Validate raw source before parsing, even when a control occurs inside a
    // syntactically unsupported quoted string or as the first source code unit.
    // An unrelated syntax error must not disguise a terminal-control bypass.
    string quoted = "fnc main():int{const string s = \"" +
        terminalControl + "\"; return 42;}";
    int quotedOffset = quoted.IndexOf(terminalControl);
    RejectDiagnostic(() => OresParser.Parse(quoted),
        $"terminal control at offset {quotedOffset}", "scalar quoted raw control");
    RejectDiagnostic(() => OresStructuredParser.Parse(quoted),
        $"terminal control at offset {quotedOffset}", "structured quoted raw control");
    string leading = terminalControl + "fnc main():int{return 42;}";
    RejectDiagnostic(() => OresParser.Parse(leading),
        "terminal control at offset 0", "scalar leading raw control");
    RejectDiagnostic(() => OresStructuredParser.Parse(leading),
        "terminal control at offset 0", "structured leading raw control");
}
Require(OresParser.Parse("fnc main():int{\r\n\treturn 42;\r\n}") is not null,
    "ordinary scalar CRLF and TAB must remain accepted");
Require(OresStructuredParser.Parse("fnc main():int{\r\n\treturn 42;\r\n}").Body.Count == 1,
    "ordinary structured CRLF and TAB must remain accepted");

// Distinguish unresolved scalar names from missing numeric operands.
foreach (string name in new[] { "undeclared_value", "_missing", "Missing2" })
{
    string unresolved = "pub fnc main(): int { return " + name + "; }";
    RejectDiagnostic(() => OresParser.Parse(unresolved),
        $"Unknown or unsupported scalar identifier at offset {unresolved.IndexOf(name, StringComparison.Ordinal)}",
        "scalar identifier rejection preserves source offset");
}
RejectDiagnostic(() => OresParser.Parse("pub fnc main(): int { return ); }"),
    "Expected integer", "punctuation remains a numeric grammar error");
Require(OresParser.Parse("pub fnc main(): int { return 40 + 2; }") is Binary,
    "scalar arithmetic remains accepted");

SuiteLedger.Run("StaticSelectAdmissionTests.Run", () => StaticSelectAdmissionTests.Run());

// Guarded mutable sharing is not implemented in either .NET bootstrap parser.
// Enforce the dedicated lexer-owned error and the original source offset.
// A generic parse failure, comment false positive, or future partial lowering
// must never be reported as successful fail-closed capability enforcement.
const string mutableShareError =
    "native rt mut share requires verified SharedMutex<T> capability, guarded lowering and allocation-domain proof in .NET Native AOT at offset ";
foreach (var source in new[] {
    // Six shared negative expressions used by the Wasm and Cranelift gates.
    "fnc main():int{return rt mut share 42;}",
    "fnc main():int{return (rt mut share 42);}",
    "fnc main():int{return 1+(rt mut share 2);}",
    "fnc main():int{return rt mut share (rt borrow 3);}",
    "fnc main():int{return rt mut share (rt mut borrow 4);}",
    "fnc main():int{return rt mut share (rt mut share 5);}",
    "fnc main():int{return rt mut share 1;}",
    // Heap owners and borrowed aliases must never be silently treated as
    // CIL i64 scalars merely because the unsupported share is nested.
    // This asserts the compiler-owned capability diagnostic, not positive
    // heap/Array/Arc support in either .NET frontend.
    "fnc main():int{return rt mut share (SharedMutex.new(42));}",
    "fnc main():int{return rt mut share (Arc.new(42));}",
    "fnc main():int{return rt mut share (Box.new(42));}",
    "fnc main():int{return rt mut share (Rc.new(42));}",
    "fnc main():int{return rt mut share (rt borrow owner);}",
    "fnc main():int{return rt mut share (rt take owner);}",
    "fnc main():int{return rt mut share (rt mut borrow owner);}",
    "fnc main():int{return rt mut share (40+2);}",

    "fnc main():int{return 1+(rt mut share 2);}",
    "fnc main():int{return rt mut share (rt mut borrow 1);}",
    "fnc main():int{return rt mut share (rt mut share 5);}",
    "fnc main():int{return rt /* gap */ mut /* second */ share 3;}",
    "fnc main():int{return rt /* outer /* nested */ gap */ mut share 6;}",
    "fnc main():int{return rt" + Environment.NewLine +
        "mut" + Environment.NewLine + "share 4;}",
    "fnc main():int{return rt // line boundary" + Environment.NewLine +
        "mut // second boundary" + Environment.NewLine + "share 8;}"
})
{
    int expectedOffset = source.IndexOf("rt", StringComparison.Ordinal);
    Require(expectedOffset >= 0, "negative test must contain ownership keyword");
    foreach (var parser in new Action[] {
        () => { _ = OresParser.Parse(source); },
        () => { _ = OresStructuredParser.Parse(source); }
    })
    {
        try
        {
            parser();
            throw new Exception("Unsupported mutable sharing was admitted: " + source);
        }
        catch (FormatException ex)
        {
            Require(ex.Message == mutableShareError + expectedOffset,
                "mutable-share denial must identify the capability and exact lexical offset: " + ex.Message);
        }
    }
}
foreach (var source in new[] {
    "fnc main():int{return 42;} // rt mut share",
    "fnc main():int{/* rt mut share */ return 42;}",
    "fnc main():int{/* rt /* mut */ share */ return 42;}"
})
{
    Require(OresParser.Parse(source) is Literal,
        "comment-only ownership words must not trigger scalar rejection");
    _ = OresStructuredParser.Parse(source);
}

// Portable annotation admission parity: parse the same immutable corpus used
// by Java/LLVM/WASM/Forge, but assert BOTH independent .NET source frontends.
{
    var corpus = Path.Combine(AppContext.BaseDirectory, "annotation-admission-v1.cases");
    var ids = new HashSet<string>(StringComparer.Ordinal);
    int passes = 0, rejects = 0;
    foreach (var line in File.ReadAllLines(corpus, System.Text.Encoding.UTF8))
    {
        if (string.IsNullOrWhiteSpace(line) || line.StartsWith('#')) continue;
        var fields = line.Split('|');
        Require(fields.Length == 7, "annotation corpus row width");
        var id = fields[0];
        Require(System.Text.RegularExpressions.Regex.IsMatch(id, @"^[a-z][a-z_0-9]*$"),
            "invalid annotation corpus id: " + id);
        Require(ids.Add(id), "duplicate annotation corpus id: " + id);
        for (int index = 1; index <= 5; ++index)
            Require(fields[index] is "pass" or "reject", "invalid annotation expectation: " + id);
        var bytes = Convert.FromBase64String(fields[6]);
        Require(Convert.ToBase64String(bytes) == fields[6], "noncanonical annotation source " + id);
        var source = new System.Text.UTF8Encoding(false, true).GetString(bytes);
        Require(System.Text.Encoding.UTF8.GetBytes(source).SequenceEqual(bytes),
            "noncanonical UTF-8 annotation source " + id);
        if (fields[4] == "reject")
        {
            rejects++;
            RejectDiagnostic(() => OresParser.Parse(source),
                "Annotations require verified compiler lowering",
                "scalar annotation parity " + id);
            RejectDiagnostic(() => OresStructuredParser.Parse(source),
                "Annotations require verified compiler lowering",
                "structured annotation parity " + id);
        }
        else
        {
            passes++;
            Require(OresParser.Parse(source) is Literal,
                "scalar annotation positive " + id);
            Require(OresStructuredParser.Parse(source) is not null,
                "structured annotation positive " + id);
        }
    }
    Require(ids.Count == 17 && passes == 3 && rejects == 14,
        "annotation admission corpus completeness");
}

// Candidate AttoLang v2 placement matrix is shared byte-for-byte with the
// conformance repository. These .NET expectations remain REJECT on BOTH frontends
// until typed AST/HIR, effect checking and Native AOT lowering are executable.
{
    var path = Path.Combine(AppContext.BaseDirectory, "annotation-compiler-corpus-v2.json");
    var corpusBytes = File.ReadAllBytes(path);
    var gitHeader = System.Text.Encoding.ASCII.GetBytes($"blob {corpusBytes.Length}\0");
    var gitInput = new byte[gitHeader.Length + corpusBytes.Length];
    gitHeader.CopyTo(gitInput, 0);
    corpusBytes.CopyTo(gitInput, gitHeader.Length);
    var blob = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(gitInput))
        .ToLowerInvariant();
    Require(blob == "de694e726cceb87c43e0684cad36619a85f90343",
        "shared v2 annotation corpus Git blob identity");
    using var document = System.Text.Json.JsonDocument.Parse(corpusBytes);
    var root = document.RootElement;
    Require(root.GetProperty("schema_version").GetString() ==
        "attolang.annotation-compiler-corpus/v2", "annotation v2 schema version");
    Require(root.GetProperty("status").GetString() ==
        "CANDIDATE_EXPECTATIONS_NOT_EXECUTED", "annotation v2 is not guest proof");
    var backendNames = new[] { "java", "llvm", "net", "wasm", "forge" };
    Require(root.GetProperty("backend_order").EnumerateArray()
        .Select(x => x.GetString()).SequenceEqual(backendNames),
        "annotation v2 ordered backend inventory");
    var rows = root.GetProperty("cases").EnumerateArray().ToArray();
    Require(rows.Length == 15, "annotation v2 candidate corpus completeness");
    var ids = new HashSet<string>(StringComparer.Ordinal);
    foreach (var row in rows)
    {
        var id = row.GetProperty("id").GetString()
            ?? throw new Exception("missing annotation case id");
        Require(ids.Add(id), "duplicate annotation v2 case: " + id);
        var expected = row.GetProperty("expected");
        Require(expected.EnumerateObject().Select(x => x.Name).SequenceEqual(backendNames),
            "v2 case backend key drift: " + id);
        Require(expected.GetProperty("net").GetString() == "reject",
            "unearned .NET annotation support: " + id);
        var source = row.GetProperty("source").GetString()
            ?? throw new Exception("missing annotation source");
        Require(source.EndsWith('\n') && !source.Contains('\r') &&
            source.Contains('@'), "invalid candidate source boundaries: " + id);
        if (source.StartsWith('@'))
        {
            // Annotation was the first active source token; a generic parse
            // failure is insufficient evidence for our typed-AOT rejection gate.
            RejectDiagnostic(() => OresParser.Parse(source),
                "Annotations require verified compiler lowering",
                "v2 scalar annotation case " + id);
            RejectDiagnostic(() => OresStructuredParser.Parse(source),
                "Annotations require verified compiler lowering",
                "v2 structured annotation case " + id);
        }
        else
        {
            // Class/actor lowering is currently unsupported; this is only
            // an overall rejection, NOT proof of an annotation-specific gate.
            Reject(() => OresParser.Parse(source), "v2 scalar nested case " + id);
            Reject(() => OresStructuredParser.Parse(source), "v2 structured nested case " + id);
        }
    }
    // All six common comment endings must not conceal a later live @Doc token.
    foreach (var eol in new[] { "\n", "\r", "\r\n", "\u0085", "\u2028", "\u2029" })
    {
        var live = "fnc main():int{return 42;} // inert" + eol + "@Doc(\"active\")";
        Reject(() => OresParser.Parse(live), "scalar live annotation after comment boundary");
        Reject(() => OresStructuredParser.Parse(live),
            "structured live annotation after comment boundary");
        var inert = "fnc main():int{return 42;} // @Doc(\"inert\")" + eol;
        Require(OresParser.Parse(inert) is Literal,
            "scalar annotation in comment is not active");
        Require(OresStructuredParser.Parse(inert) is not null,
            "structured annotation in comment is not active");
    }
}

// Annotation effects cannot be erased by either Native AOT source path.
foreach (var annotation in new[] {
    "@Ret(int)", "@FromJson(\"id\")", "@Critical(1)",
    "@RequiresPermission(\"ffi\")", "@UnknownMacro", "@ActorMaxThreads"
})
{
    var source = annotation + "\nfnc main(): int { return 42; }";
    RejectDiagnostic(() => OresParser.Parse(source),
        "Annotations require verified compiler lowering",
        "scalar Native AOT annotation " + annotation);
    RejectDiagnostic(() => OresStructuredParser.Parse(source),
        "Annotations require verified compiler lowering",
        "structured Native AOT annotation " + annotation);
}
Require(OresParser.Parse("fnc main():int{return 42;} // @Ret(int)") is Literal,
    "annotation in scalar comment remains inert");
Require(OresStructuredParser.Parse("fnc main():int{return 42;} // @Ret(int)") is not null,
    "annotation in structured comment remains inert");

// Durable M0 is not lowered by the .NET Native AOT compiler. Exercise the
// real structured lexer/parser boundary, not a source-substring approximation.
foreach (var durableSource in new[] {
    "define activity Payments as charge(int cents)->int{return cents;} end",
    "define workflow Checkout as run(int id)->int{return id;} end",
    "pub define activity Payments as charge(int cents)->int{return cents;} end",
    "pub define workflow Checkout as run(int id)->int{return id;} end",
    "define pub activity Payments as charge(int cents)->int{return cents;} end",
    "define pub workflow Checkout as run(int id)->int{return id;} end",
    "define /* whitespace token */ activity Payments as charge(int cents)->int{return cents;} end",
    "define /* outer /* inner */ outer */ workflow Checkout as run(int id)->int{return id;} end"
})
    RejectDiagnostic(() => OresStructuredParser.Parse(durableSource),
        "DURABLE_M0_BACKEND_UNSUPPORTED",
        "durable M0 declaration must fail before CIL or Native AOT emission");
Require(OresStructuredParser.Parse(
    "fnc main():int{/* define activity Fake as */ // define workflow Fake as\n return 42; }")
    .Body.Count == 1, "comments mentioning durable declarations must not trigger capability rejection");

var durableM0SourcePath = Path.Combine(AppContext.BaseDirectory,
    "contracts", "durable-m0", "v1", "checkout.atto");
RejectDiagnostic(() => OresStructuredParser.Parse(File.ReadAllText(durableM0SourcePath)),
    "DURABLE_M0_BACKEND_UNSUPPORTED",
    "shared Java/LLVM/.NET/Wasm declaration corpus must fail before unimplemented CIL lowering");
// Shared canonical manifest *reference*, not .NET compiler manifestation:
// LLVM CMake, .NET System.Text.Json, Wasm Node and conformance Node load
// these exact bytes, never a copied claim that a backend emitted them.
var durableM0Path = Path.Combine(AppContext.BaseDirectory,
    "contracts", "durable-m0", "v1", "manifest-v1.json");
var durableM0ShaPath = Path.Combine(AppContext.BaseDirectory,
    "contracts", "durable-m0", "v1", "manifest-v1.sha256");
byte[] durableM0Bytes = File.ReadAllBytes(durableM0Path);
const string durableM0PinnedSha = "aa1eed7637b99d8c270c3cd7a3f15ab83acf0463b00ebaa58f0f52c8dd525784";
var durableM0ActualSha = Convert.ToHexString(
    System.Security.Cryptography.SHA256.HashData(durableM0Bytes)).ToLowerInvariant();
Require(durableM0Bytes.Length == 1671 &&
    durableM0ActualSha == durableM0PinnedSha &&
    File.ReadAllText(durableM0ShaPath).Trim() == durableM0PinnedSha,
    "DURABLE_M0_MANIFEST_DRIFT: candidate reference bytes, size or SHA-256 changed");
using (var durableM0Doc = System.Text.Json.JsonDocument.Parse(durableM0Bytes))
{
    var root = durableM0Doc.RootElement;
    Require(root.GetProperty("format").GetString() == "atto.durable.manifest.v1",
        "durable M0 reference manifest version");
    var activity = root.GetProperty("activities")[0];
    Require(activity.GetProperty("id").GetString() == "Billing.PaymentProvider",
        "activity target must be module-qualified");
    var workflow = root.GetProperty("workflows")[0];
    Require(workflow.GetProperty("id").GetString() == "Billing.Checkout",
        "workflow target must be module-qualified");
    var commands = workflow.GetProperty("commands");
    Require(commands.GetArrayLength() == 3,
        "durable M0 reference must preserve three ordered history commands");
    for (int step = 0; step < commands.GetArrayLength(); step++)
        Require(commands[step].GetProperty("order").GetInt32() == step,
            "durable M0 history order must be dense and stable");
    Require(commands[0].GetProperty("target").GetString() == "Billing.PaymentProvider.charge",
        "durable activity call must have canonical qualified target");
    Require(workflow.GetProperty("queries")[0].GetProperty("endpoint").GetString() == "status",
        "read-only query must remain outside ordered history");
    byte[] reencoded = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(root);
    Require(reencoded.AsSpan().SequenceEqual(durableM0Bytes),
        "System.Text.Json must preserve exact canonical candidate bytes");
}
byte[] durableM0Mutation = (byte[])durableM0Bytes.Clone();
durableM0Mutation[0] ^= 1;
Require(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
    durableM0Mutation)).ToLowerInvariant() != durableM0PinnedSha,
    "mutated manifest must not retain approved source-free reference digest");
Console.WriteLine("DURABLE_M0_REFERENCE_ONLY|sha256=" + durableM0PinnedSha +
    "|bytes=1671|not_guest_execution");
// Cross-backend namespace/lifecycle parity: the NativeAOT compiler does
// not yet implement manifest-indexed namespace import or once-only init.
// Unreachable files do not enter the graph, and unsupported imports fail
// before CIL emission rather than executing an ambient package.
{
    string root = Path.Combine(Path.GetTempPath(), "oreslang-ns-parity-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(root);
    try
    {
        string main = Path.Combine(root, "main.ores");
        string startup = Path.Combine(root, "startup.ores");
        string unrelated = Path.Combine(root, "unrelated.ores");
        File.WriteAllText(unrelated, "not valid ores source");
        File.WriteAllText(main, "fnc main()->int { return 1; }");
        Require(OresSourceModuleCompiler.Compile(main, new[] { root }).Sources.Count == 1,
            "unreferenced namespace provider must not enter NativeAOT module graph");

        File.WriteAllText(main,
            "import namespace billing as payments from \"checkout\"; fnc main()->int { return 1; }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "manifest-verified multi-file package linker",
            "namespace import needs exact manifest ownership");

        ContextualImportParserSelfTest.Run();
        FrozenImportGraphSelfTest.Run();

        // Standalone compilation must also refuse lifecycle hooks; only
        // checking linked dependency imports is insufficient.
        File.WriteAllText(main, "fnc init()->int { return 9; } fnc main()->int { return 1; }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "once-only reachable initialization lowering",
            "standalone private init cannot be compiled as an ordinary callable");
        File.WriteAllText(main, "pub fnc init()->int { return 9; } fnc main()->int { return 1; }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "once-only reachable initialization lowering",
            "standalone public init cannot be compiled as an ordinary callable");

        File.WriteAllText(startup, "pub fnc init()->int { return 9; }");
        File.WriteAllText(main,
            "import fnc init from \"./startup.ores\"; fnc main()->int { return init(); }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "once-only reachable initialization lowering",
            "lifecycle init cannot become an ordinary imported callable");

        // Rejection must reach transitive linked sources and module wrappers:
        // a caller cannot suppress init admission by changing the import kind.
        File.WriteAllText(startup,
            "define module Startup as pub fnc init()->int { return 9; } end");
        File.WriteAllText(main,
            "import module Startup from \"./startup.ores\"; fnc main()->int { return 1; }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "once-only reachable initialization lowering",
            "linked module-scoped init requires a verified once-only lifecycle");

        File.WriteAllText(startup,
            "import namespace billing from \"checkout\"; pub fnc helper()->int { return 2; }");
        File.WriteAllText(main,
            "import fnc helper from \"./startup.ores\"; fnc main()->int { return helper(); }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "manifest-verified multi-file package linker",
            "transitively linked namespace import must reject before CIL emission");

        // Additional cross-backend regression #1: the same-package +/
        // selector cannot bypass the missing manifest-owned namespace graph.
        File.WriteAllText(main,
            "import namespace billing from \"+/\"; fnc main()->int { return 1; }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "manifest-verified multi-file package linker",
            "unverified same-package namespace import must fail before CIL");

        // Regression #2: even a qualified scalar call cannot authorize an
        // unpinned namespace import by satisfying a lexical name.
        File.WriteAllText(main,
            "import namespace billing as payments from \"checkout\"; " +
            "fnc main()->int { return payments.answer(); }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "manifest-verified multi-file package linker",
            "qualified namespace calls require package-authenticated providers");

        // Regression #3: transitive imports with +/ are just as forbidden
        // as direct imports until the NativeAOT namespace linker exists.
        File.WriteAllText(startup,
            "import namespace billing from \"+/\"; pub fnc helper()->int { return 2; }");
        File.WriteAllText(main,
            "import fnc helper from \"./startup.ores\"; fnc main()->int { return helper(); }");
        RejectDiagnostic(() => OresSourceModuleCompiler.Compile(main, new[] { root }),
            "manifest-verified multi-file package linker",
            "transitive same-package namespace import must fail before CIL");

        // Regression #4: an unreachable file containing forbidden namespace
        // syntax must remain outside the reachable compilation closure.
        File.WriteAllText(unrelated,
            "import namespace billing from \"checkout\"; fnc bad()->int { return 999; }");
        File.WriteAllText(main, "fnc main()->int { return 1; }");
        Require(OresSourceModuleCompiler.Compile(main, new[] { root }).Sources.Count == 1,
            "unreachable namespace source must not enter the NativeAOT linker");

        // A failed admission must not contaminate a later independent
        // compilation; unrelated files remain outside the reachable graph.
        File.WriteAllText(main, "fnc main()->int { return 1; }");
        Require(OresSourceModuleCompiler.Compile(main, new[] { root }).Sources.Count == 1,
            "rejected import must not alter subsequent standalone compilation");
    }
    finally { Directory.Delete(root, true); }
}

// Opaque top types and value-producing conditionals are language-reserved,
 // but this i64-only bootstrap has no tagged dynamic-value ABI or typed CFG
 // lowering for them yet. Reject before OresIR/CIL emission.
foreach (var opaque in new[] { "any", "unknown", "Any", "Unknown" })
    RejectDiagnostic(
        () => OresParser.Parse("fnc main():" + opaque + "{return 1;}"),
        "tagged opaque-value ABI",
        "opaque top type " + opaque);
RejectDiagnostic(
    () => OresParser.Parse("fnc main():int{return 1 ? 2 : 3;}"),
    "ternary expression requires bool typing and CFG branch-merge lowering",
    "ternary must not fall through to i64 CIL lowering");
Require(OresParser.Parse("fnc main():int{return 1;} // any unknown ?") is Literal,
    "opaque-top and ternary tokens in comments remain lexically invisible");


foreach (var wrapperCase in new[] {
    (
        "fnc main():int{ val nested: Future<Future<int>> = value; return 1; }",
        "Nested Future remains nested; implicit Future flatten is forbidden"
    ),
    (
        "fnc main():int{ val nested: Future<Future<Option<int>>> = value; return 1; }",
        "Nested Future remains nested; implicit Future flatten is forbidden"
    ),
    (
        "fnc main():int{ val nested: Option<Option<int>> = value; return 1; }",
        "Nested Option remains nested; implicit Option flatten is forbidden"
    ),
    (
        "fnc main():int{ val nested: Option<Option<Future<int>>> = value; return 1; }",
        "Nested Option remains nested; implicit Option flatten is forbidden"
    )
})
    RejectDiagnostic(
        () => OresParser.Parse(wrapperCase.Item1),
        wrapperCase.Item2,
        "nested wrapper must fail closed without implicit canonicalization");
Require(OresParser.Parse(
    "fnc main():int{return 1;} // Future<Future<int>> Option<Option<int>>") is Literal,
    "nested-wrapper tokens in comments remain lexically invisible");
// Two-word runtime declaration kinds must never become scalar CIL or
// unguarded native state. They are distinct from ordinary actor declarations.
foreach (var (source, code) in new[] {
    ("define state container Counter as end", "STATE_CONTAINER_BACKEND_UNSUPPORTED"),
    ("define pub state /* comment */ container Counter as end", "STATE_CONTAINER_BACKEND_UNSUPPORTED"),
    ("pub define state container Counter as end", "STATE_CONTAINER_BACKEND_UNSUPPORTED"),
    ("define virtual actor Cart as end", "VIRTUAL_ACTOR_BACKEND_UNSUPPORTED"),
    ("define pub virtual /* comment */ actor Cart as end", "VIRTUAL_ACTOR_BACKEND_UNSUPPORTED"),
    ("pub define virtual actor Cart as end", "VIRTUAL_ACTOR_BACKEND_UNSUPPORTED")
})
{
    RejectDiagnostic(() => OresParser.Parse(source), code, "scalar declaration gate");
    RejectDiagnostic(() => OresStructuredParser.Parse(source), code, "structured declaration gate");
}
Require(OresParser.Parse("fnc main():int{return 42;} // define virtual actor X") is Literal,
    "comment text must not become declaration");
Require(OresStructuredParser.Parse("fnc main():int{return 42;} // define state container X") is not null,
    "structured comments must not become declarations");

// The arithmetic-only API retains its representation. Guarded programs
// enter production through the independently verified CFG entry.
foreach (var guardSource in new[] {
    "fnc main():int{guard true{return 1;}return 42;}",
    "fnc main():int{guard 1>0 else return 1; end return 42;}",
    "fnc main():int{guard false{return 1;}return 42;}"
})
{
    RejectDiagnostic(() => OresParser.Parse(guardSource),
        "GUARD_BACKEND_UNSUPPORTED", "scalar IR guard admission");
    Require(OresStructuredCfgLowering.TryLowerGuardedModule(guardSource) is not null,
        "production guard source must lower to verified CFG");
}
Require(OresStructuredCfgLowering.TryLowerGuardedModule(
    "fnc main():int{if true{guard false{return 1;}}else{return 2;}return 42;}") is not null,
    "production guard nested in a typed if");
Require(OresStructuredCfgLowering.TryLowerGuardedModule(
    "fnc main():int{return 42;} // guard is comment") is null,
    "comment guard must not select production CFG");
RejectDiagnostic(() => OresStructuredCfgLowering.TryLowerGuardedModule(
    "fnc main():int{guard false else val int x=1; end return 42;}"),
    "E_GUARD", "production guard rejects a nonterminal failure path");
var optionGuard = OresStructuredCfgLowering.TryLowerGuardedModule("""
    fnc checked(int prefix, Option<int> value, int suffix): int {
        guard value.is_some() else return suffix; end
        return prefix + value.unwrap_or(0);
    }
    fnc main(): int { return checked(2, Some(40), 1); }
    """);
Require(optionGuard is not null && optionGuard.Helpers.Single().Parameters.SequenceEqual(
        new[] { IrValueType.I64, IrValueType.Bool, IrValueType.I64, IrValueType.I64 }),
    "Option helper slots retain separate tags and payloads in source argument order");
Reject(() => OresStructuredParser.Parse("fnc main():int{let int guard=42;return 42;}"),
    "guard cannot be reused as a binding name");
Require(OresParser.Parse("fnc main():int{return 42;} // guard is comment") is Literal,
    "guard in a comment must not trigger source admission");
Require(OresStructuredParser.Parse(
    "fnc main():int{return 42;} // guard is comment") is not null,
    "structured parser must ignore guard in comments");

// Shipping scalar parser has no class-method CIL/Native AOT lowering.
 // It must reject the exact Java receiver-parity sources before emission,
 // independently of the experimental structured parser's diagnostic gate.
foreach (var source in new[] {
    "define class X1 as foo():void {} end",
    "define class X2 as foo(self):void {} end",
    "define class X as foo():void {} foo(self):void {} end",
    "define class X as foo(int x):int {return x;} foo(self,int x):int {return x;} end",
    "define class X as x():void {} x(mut self)():void {} end",
    "define class X as x(mut self)():void {} x():void {} end",
    "define class X as x(int n):void {} x(mut self,int n):void {} end",
    "define class X as x(self)(int n):void {} end",
    "define class X as x(string a):void {} y(mut self,int x):void {} end",
    "define actor X as x():void {} x(mut self)():void {} end",
    "define actor X as x(int n):void {} x(mut self,int n):void {} end"
})
    Reject(() => OresParser.Parse(source), "unimplemented class method receiver parity");
// Source supervisors are not scalar functions. The shipping parser must
// reject typed CONTROL authority before a generic fnc diagnostic or CIL.
foreach (var source in new[] {
    "define supervisor S1 as on_panic(f: Failure): void { return; } end",
    "pub define supervisor S1 as end",
    "define pub supervisor S1 as end",
    "define supervisor S1 extends Actor as end",
    "define supervisor S1 implements Observer as end",
    "define supervisor S1 with RestartPolicy as end",
    "define supervisor actor S1 as end",
})
    RejectDiagnostic(
        () => OresParser.Parse(source),
        "Source supervisors require typed Failure, owned CONTROL dispatch",
        "shipping scalar source supervisor must fail before CIL");
Require(OresParser.Parse(
    "fnc main():int{return 42;} // define supervisor Fake extends Actor") is Literal,
    "source supervisor words in scalar comments must not be CONTROL");
Require(OresParser.Parse(
    "fnc main():int{return 42;} /* define /* supervisor */ supervisor S1 */") is Literal,
    "nested scalar source comments must not be CONTROL");

// Nominal enum overloads require compiler-owned type identities and an
// executable selected-slot ABI. The scalar .NET frontend must not accept
// their source syntax before those paths exist (including case payloads).
foreach (var source in new[] {
    "define enum Color as\n  Red\n  Blue\nend\nfnc main():int{return 1;}",
    "define enum Color as\n  Red\nend\ndefine enum Mode as\n  Fast\nend\n" +
        "fnc pick(Color x):int{return 1;} fnc pick(Mode x):int{return 2;} " +
        "fnc main():int{return 0;}"
})
{
    try { _ = OresParser.Parse(source); }
    catch (FormatException ex) when (
        ex.Message.Contains("nominal enum overloads require compiler-bound dispatch",
            StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported nominal enum source must fail with an explicit diagnostic");
}
Require(OresParser.Parse("fnc main():int{return 1;} // enum is comment") is Literal,
    "enum inside a source comment must not trigger overload admission");
Require(OresParser.Parse(
    "fnc main():int{return 1;} /* enum Color /* enum Mode */ end */") is Literal,
    "nested block-comment enum words must not trigger overload admission");

SingletonDeclarationAdmissionTests.Run();
SingletonStage0Tests.Run();
IsolationPolicySelfTest.Run();
WorkerProtocolSelfTest.Run();
WorkerOutputIsolationSelfTest.Run();
WorkerTextAbiSelfTest.Run();
LambdaTextSourceSelfTest.Run();
ExecutionCallbackContextTests.Run();
ExecutionCallbackSourceGateTests.Run();
SuiteLedger.Run("ClosedAggregateSpreadPlanTests.Run", () => ClosedAggregateSpreadPlanTests.Run()); // closed inferred struct/record spread plans
SuiteLedger.Run("PortableScalarV1Tests.Run", () => PortableScalarV1Tests.Run());
SuiteLedger.Run("NativeScalarZeroTests.Run", () => NativeScalarZeroTests.Run()); // 5 pinned .ores zero assertions: typed IR + emitted CIL, not NativeAOT
SuiteLedger.Run("ScalarMacroParityTests.Run", () => ScalarMacroParityTests.Run()); // stage-0 define macro parity (Java #2049 / LLVM #1026)
SuiteLedger.Run("DotnetHostImportTests.Run", () => DotnetHostImportTests.Run()); // compiled System.Math.Abs(i64) CIL metadata and fail-closed imports
SuiteLedger.Run("VmIsolateHostTests.Run", () => VmIsolateHostTests.Run());
SuiteLedger.Run("VmIsolateHostHardeningTests.Run", () => VmIsolateHostHardeningTests.Run());
SuiteLedger.Run("OptionResultTrapAdmissionTests.Run", () => OptionResultTrapAdmissionTests.Run());
SuiteLedger.Run("OptionI64CompilerTests.Run", () => OptionI64CompilerTests.Run()); // opt-in typed Option<int> source -> verified CFG -> CIL
SuiteLedger.Run("CoreTypeRegistryTests.Run", () => CoreTypeRegistryTests.Run()); // canonical type identity, allocation, drop, Send and parser admission
SuiteLedger.Run("PreludeWidthTests.Run", PreludeWidthTests.Run); // int/i64/int64 are one import-free type
SuiteLedger.Run("FixedArrayOptionCompilerTests.Run", () => FixedArrayOptionCompilerTests.Run()); // immutable Array<int>.get -> tagged Option<int> verified CIL
SuiteLedger.Run("SafeCollectionSourceAdmissionTests.Run", () => SafeCollectionSourceAdmissionTests.Run()); // indexed collection access remains fail-closed
// Shared TCP-pool capabilities are not guest-lowered by either .NET frontend.
// Deny in both the shipping scalar CLI path and the structured CFG path;
// a host-only HTTP/1.1 socket provider is not an actor-shared pool.
Require(OresParser.Parse("fnc main():int{return 42;} // tcp.pool") is Literal,
    "a TCP-pool marker in a source comment must not affect scalar execution");
foreach (var source in new[] {
    "fnc main():int{return tcp.pool(1);}",
    "fnc main():int{return pool.acquire_async(1);}",
    "fnc main():int{return lease.exchange_async(42);}",
    "fnc main():int{return await pool.acquire_async(1);}",
    "fnc main():int{return rt share payload;}"
})
{
    foreach (var parse in new Action<string>[] {
        text => { _ = OresParser.Parse(text); },
        text => { _ = OresStructuredParser.Parse(text); }
    })
    {
        try { parse(source); }
        catch (FormatException ex) when (!string.IsNullOrWhiteSpace(ex.Message)) { continue; }
        throw new Exception("Unsupported TCP-pool guest effect reached .NET lowering: " + source);
    }
}
// A model declaration must be explicitly denied before scalar IR/CIL emission.
// Both public declaration orders share the same unsupported diagnostic.
foreach (var source in new[] {
    "define model PriceEstimate() as AddTax(10) end",
    "define model x as Identity() end",
    // Acceptance snippet from the define-model rollout (atto-common-source
    // model-graph fixtures/accept_classifier.ores): must fail closed the
    // same way — nominal ModelGraphs are not yet assumed executable here.
    "define model Classifier as Dense(784, 512) ReLU() Dense(512, 10) end",
    "define pub model PriceEstimate() as AddTax(10) end",
    "pub define model PriceEstimate() as AddTax(10) end",
    "define /* comment */ model PriceEstimate() as AddTax(10) end"
})
    RejectDiagnostic(() => OresParser.Parse(source), "MODEL_LOWERING_UNSUPPORTED",
        "unlowered .NET nominal ModelGraph");
Require(OresParser.Parse(
    "fnc main():int{return 42;} /* define model Fake as Op() end */") is Literal,
    "commented-out model declarations are inert");
Require(OresParser.Parse(
    "fnc main():int{return 42;} // define model Fake as Op() end") is Literal,
    "model text in line comments remains inert");

SuiteLedger.Run("CriticalSuspendsBoundaryTests.Run", () => CriticalSuspendsBoundaryTests.Run()); // compiler-owned scalar admission, not runtime critical support
SuiteLedger.Run("AttoSemanticNegativeGateTests.Run", () => AttoSemanticNegativeGateTests.Run()); // canonical .atto negatives + IR/CIL positive controls (not NativeAOT)
SuiteLedger.Run("AsyncOnlyIoPolicyTests.Run", () => AsyncOnlyIoPolicyTests.Run());
SuiteLedger.Run("CapabilityIoLifecycleV1SelfTest.Run", () => CapabilityIoLifecycleV1SelfTest.Run());
SuiteLedger.Run("StdEnvHostSnapshotV1SelfTest.Run", () => StdEnvHostSnapshotV1SelfTest.Run()); // host-only, no std/env guest link
SuiteLedger.Run("ActorStateSchemaAdmissionTests.Run", () => ActorStateSchemaAdmissionTests.Run());
SuiteLedger.Run("ActorStateLayoutIntegrationTests.Run", () => ActorStateLayoutIntegrationTests.Run());
SuiteLedger.Run("ActorGeneratedCounterTests.Run", () => ActorGeneratedCounterTests.Run());
SuiteLedger.Run("VmActorStateCellsTests.Run", () => VmActorStateCellsTests.Run()); // compiled but never executed before 2026-11-20
SuiteLedger.Run("VmMailRecordBudgetTests.Run", () => VmMailRecordBudgetTests.Run());
SuiteLedger.Run("VmActorHeapModelTests.Run", () => VmActorHeapModelTests.Run()); // atto-spec ch. 27 actor heap model for OresVmHost actors
SuiteLedger.Run("AttoActorStateHeapTests.Run", () => AttoActorStateHeapTests.Run()); // atto-spec ch. 27 actor state on the 32-bit slab heap
SuiteLedger.Run("AttoActorStateUpgradeV1Tests.Run", () => AttoActorStateUpgradeV1Tests.Run()); // atto-spec ch. 27 3.3-3.4 actor state adopt/migrate (CBC21 HU-M)
SuiteLedger.Run("ActorCodeRouteV1Tests.Run", () => ActorCodeRouteV1Tests.Run()); // atto-spec ch. 27 3.3-3.4 actor code route: in-place generated-code switch
SuiteLedger.Run("ActorGenerationSourceEmitterTests.Run", () => ActorGenerationSourceEmitterTests.Run()); // hot upgrade between .atto versions linked ahead of time
SuiteLedger.Run("ActorScalarSourceTests.Run", () => ActorScalarSourceTests.Run()); // migration blocks on the .atto files every backend shares
SuiteLedger.Run("ActorUpgradeCheckV1Tests.Run", () => ActorUpgradeCheckV1Tests.Run()); // build-time upgrade verdict equals the live one (atto-cbc21 HU02)
SuiteLedger.Run("EventSourcedActorTests.Run", () => EventSourcedActorTests.Run()); // the same programs as Java, Rust and Cranelift; running them needs the C++ runtime
SuiteLedger.Run("ActorSealedStateTests.Run", () => ActorSealedStateTests.Run()); // every actor uses handle_state, serial ones included
SuiteLedger.Run("AttoKeyedActorShardsV1Tests.Run", () => AttoKeyedActorShardsV1Tests.Run()); // one actor per key; shards move with state and unread mail
SuiteLedger.Run("AttoDurableKeyedActorsChecks.Run", () => AttoDurableKeyedActorsChecks.Run()); // the same over SQLite: state survives the owning process
SuiteLedger.Run("AttoActorCanaryV1Tests.Run", () => AttoActorCanaryV1Tests.Run()); // automatic canary controller over the cohort
SuiteLedger.Run("AttoDeployReceiptsV1Tests.Run", () => AttoDeployReceiptsV1Tests.Run()); // operation IDs and receipts over the cohort
SuiteLedger.Run("AttoActorCohortV1Tests.Run", () => AttoActorCohortV1Tests.Run()); // same-process canary, rollback, fault and restart over ActorCodeRouteV1
SuiteLedger.Run("ShiftOperatorTests.Run", () => ShiftOperatorTests.Run()); // atto-spec bitwise-and-stream-operators-v1 shifts on the real CLR
SuiteLedger.Run("DeclaredActorCounterV2Tests.Run", () => DeclaredActorCounterV2Tests.Run());
SuiteLedger.Run("CounterMainV2Tests.Run", () => CounterMainV2Tests.Run());
SuiteLedger.Run("ActorSpawnQuotaGateSelfTest.Run", () => ActorSpawnQuotaGateSelfTest.Run());
SuiteLedger.Run("SourceByteBudgetTests.Run", () => SourceByteBudgetTests.Run());
SuiteLedger.Run("ExecutionGraphV1Tests.Run", () => ExecutionGraphV1Tests.Run());
SuiteLedger.Run("OwnedF32RegionV1Tests.Run", () => OwnedF32RegionV1Tests.Run());
SuiteLedger.Run("OwnedF32GraphV1Tests.Run", () => OwnedF32GraphV1Tests.Run());
SuiteLedger.Run("ActorAwaitSourceTests.Run", () => ActorAwaitSourceTests.Run());

// The scalar bootstrap must reserve each execution-domain/nb form and
// reject it before emitting a misleading CIL host fallback.
foreach (var forbidden in new[] {
    "gpu {}", "cpu {}", "nb gpu {}", "nb cpu {}",
    "gpu { cpu { gpu {} } }", "nb gpu { nb cpu {} }",
    "gpu", "cpu", "nb"
})
{
    try { _ = OresParser.Parse("fnc main():int{return " + forbidden + ";}"); }
    catch (FormatException ex) when (ex.Message.Contains(
        // Main's execution-region admission (newer) owns the wording; the
        // contract is the explicit refusal of any implicit CPU fallback.
        "no implicit CPU fallback",
        StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported execution domain was not specifically rejected: " + forbidden);
}
Require(OresParser.Parse("fnc main():int{return 42;} // nb gpu { cpu {} }") is Literal,
    "commented execution keywords must not be admitted as code");

SuiteLedger.Run("ActorPipelineSelectorTests.Run", () => ActorPipelineSelectorTests.Run()); // v1 selector-only contract
SuiteLedger.Run("ElmCompositionAdmissionTests.Run", () => ElmCompositionAdmissionTests.Run());
SuiteLedger.Run("HeapContainerSourceBoundaryTests.Run", () => HeapContainerSourceBoundaryTests.Run()); // actual scalar compiler fail-closed heap/container checks
SuiteLedger.Run("StructuralPatternAdmissionTests.Run", () => StructuralPatternAdmissionTests.Run());
SuiteLedger.Run("QuotedTemplateSourceTests.Run", () => QuotedTemplateSourceTests.Run()); // real source lexers and single-quote import graph
SuiteLedger.Run("AdtSourceAdmissionTests.Run", () => AdtSourceAdmissionTests.Run());
SuiteLedger.Run("AdtGuardParityAdmissionTests.Run", () => AdtGuardParityAdmissionTests.Run()); // 24 exact canonical fixtures, not an unsupported-source parity pass
SuiteLedger.Run("NumericSeparatorParityTests.Run", () => NumericSeparatorParityTests.Run());
SuiteLedger.Run("ExplicitExportSyntaxTests.Run", () => ExplicitExportSyntaxTests.Run());
SuiteLedger.Run("CrossBackendCheckedI64ParityTests.Run", () => CrossBackendCheckedI64ParityTests.Run());
SuiteLedger.Run("StrictI64ProofTests.Run", () => StrictI64ProofTests.Run());
SuiteLedger.Run("Signed64CandidateParityTests.Run", () => Signed64CandidateParityTests.Run()); // ten source-identical i64 candidates 40-49: typed IR + emitted CIL, not NativeAOT
SuiteLedger.Run("StrictSigned64ArithmeticSelfTest.Run", () => StrictSigned64ArithmeticSelfTest.Run()); // host reference semantics vs shared Java contract vectors
SuiteLedger.Run("StrictSigned64GuestRemTests.Run", () => StrictSigned64GuestRemTests.Run()); // Integer.rem/mod/pow verified IR + runtime MemberRef CIL, not NativeAOT
SuiteLedger.Run("IntegerDivTruncTests.Run", () => IntegerDivTruncTests.Run()); // structured source + verified CFG, not NativeAOT
SuiteLedger.Run("ActorHierarchyMlAdmissionTests.Run", () => ActorHierarchyMlAdmissionTests.Run());
SuiteLedger.Run("AsyncInteropFailClosedTests.Run", () => AsyncInteropFailClosedTests.Run());
SuiteLedger.Run("EtsPgFailClosedTests.Run", () => EtsPgFailClosedTests.Run());
await HostTaskObservationTests.Run();
await AsyncSourceSliceTests.Run();
FiniteOntologyTests.Run();
SuiteLedger.Run("TaskI64SourceTests.Run", () => TaskI64SourceTests.Run());
await RootTaskI64Tests.Run();

// Source actor syntax must fail at a semantic actor boundary, never as an
// accidental scalar-fnc parse error. Legacy actors remain rejected outright;
// canonical isolated actors first validate a bounded sealed state schema.
RejectDiagnostic(
    () => OresParser.Parse(
        "define actor Worker as { pub fnc on_message(int n): int { return n; } }"),
    "sealed state/handle_state and scheduler-owned logical continuation frames",
    "legacy source actor must remain fail closed");

RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { count: int = 0; enabled: bool = true; } " +
        "pub increment(): int { return self.handle_state(critical |s| -> s.count); } end"),
    "Source actor state schema parsed; sealed handle_state and generation-fenced logical-turn lowering is unavailable",
    "canonical isolated actor schema must reach the precise lowering boundary");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { count: int = 0; count: int = 1; } end"),
    "Duplicate actor state field 'count'",
    "duplicate isolated actor state field");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { label: float = 0; } end"),
    "Actor state schema admits only int/bool fields",
    "unsupported isolated actor state type");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { count: int = 9223372036854775808; } end"),
    "Actor int state default overflows signed i64",
    "isolated actor state i64 overflow");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { count: int = -9223372036854775808; } end"),
    "Source actor state schema parsed; sealed handle_state and generation-fenced logical-turn lowering is unavailable",
    "signed i64 minimum actor state default reaches the lowering boundary");
var actorStateOverflowFields = string.Join(" ", Enumerable.Range(0, 17)
    .Select(i => $"f{i}: int = 0;"));
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { " + actorStateOverflowFields + " } end"),
    "Actor state schema field limit exceeded (16)",
    "isolated actor state field count is bounded");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as state { enabled: bool = 1; } end"),
    "Actor bool state default must be true or false",
    "isolated actor bool default");
RejectDiagnostic(
    () => OresParser.Parse("define isolated actor Counter as state { } end"),
    "Actor state schema requires at least one field",
    "isolated actor empty state schema");
RejectDiagnostic(
    () => OresParser.Parse(
        "define isolated actor Counter as let count: int = 0; end"),
    "Isolated actor requires sealed state",
    "isolated actor cannot fall back to legacy scalar fields");
Require(OresParser.Parse(
    "fnc main():int{return 1;} /* define isolated actor Ghost as state { count:int=0; } */") is Literal,
    "actor keywords in comments remain lexically invisible");
Reject(() => OresParser.Parse("fnc main():int { return 1=2; }"), "assignment expression");
Reject(() => OresParser.Parse("fnc main():int { const x = 1; return x; }"), "local assignment");

// Immutable-default v1 / five-backend admission (common-source #203).
// Shipping scalar .NET has no locals. Reject all new spellings BEFORE
// CIL/Native AOT emission; a generic parse rejection is not proof that
// readonly semantics have been implemented. The structured path is
// separately staged in #201/#282 and requires real Native AOT validation.
foreach (var source in new[] {
    "fnc main():int { int x = 7; return x; }",
    "fnc main():int { const x = 7; return x; }",
    "fnc main():int { const int x = 7; return x; }",
    "fnc main():int { const x: int = 7; return x; }",
    "fnc main():int { int x = 7; int y = x * 3; return y; }",
    "fnc main():int { int x = 7; set x <- 8; return x; }",
    "fnc main():int { int x = 7; x += 1; return x; }",
    "fnc main():int { const x = 7; set x <- 8; return x; }",
    "fnc main():int { int x = x + 1; return x; }",
    "fnc main():int { int x = y; int y = 7; return x; }",
    "fnc main():int { int x = 7; int x = 8; return x; }",
    "fnc main():int { const x; return 7; }",
    "fnc main():int { const x = undefined_name; return x; }",
    "fnc main():int { string x = 7; return 0; }",
    "fnc main():int { const unused = 9223372036854775807 + 1; return 7; }",
    "fnc main(int x):int { const y = x + 1; return y; }"
}) {
    Reject(() => OresParser.Parse(source),
        "shipping scalar compiler must fail closed on immutable-default locals");
}
// False keyword detection from comments would change scalar semantics.
Require(OresParser.Parse("fnc main():int{return 42;} // const x = 7;") is Literal,
    "immutable declaration comment must not be compiled as a binding");


// The .NET scalar compiler must NOT claim guest access to host slab pins or
// raw TCP pooling until a typed actor-ownership lowering and NativeAOT
// transport boundary are actually implemented.
foreach (var source in new[] {
    "fnc main():int{return FrozenTcpSlab.pin();}",
    "fnc main():int{return FrozenBytes.read_at(0);}",
    "fnc main():int{return SharedBuffer.pin();}",
    "fnc main():int{return TcpPool.acquire_async();}",
    "fnc main():int{return rt share socket;}",
    "fnc main():int{return rt mut share socket;}"
}) {
    Reject(() => OresParser.Parse(source),
        "unsupported host-only TCP slab or guest pooling source");
}

SuiteLedger.Run("FrozenTcpSlabSelfTest.Run", () => FrozenTcpSlabSelfTest.Run()); // host-only immutable shared-buffer parity
SuiteLedger.Run("TcpPoolLeaseLedgerSelfTest.Run", () => TcpPoolLeaseLedgerSelfTest.Run()); // trusted TCP lease authority, no socket I/O
await SingletonCellStage0Tests.Run();
await SingletonDomainRegistryStage0Tests.Run();
await TcpPoolPhysicalCloseLoopbackSelfTest.RunAsync(); // host-only real TCP close fence
SuiteLedger.Run("ActorIoEnvelopeSelfTest.Run", () => ActorIoEnvelopeSelfTest.Run());
SuiteLedger.Run("ActorRefNoWireSelfTest.Run", () => ActorRefNoWireSelfTest.Run());
SuiteLedger.Run("ActorMailboxBoundsSelfTest.Run", () => ActorMailboxBoundsSelfTest.Run());
SuiteLedger.Run("ActorMailboxAtomicBatchSelfTest.Run", () => ActorMailboxAtomicBatchSelfTest.Run()); // HOST-only single-mailbox turn transaction, not source actor CIL
SuiteLedger.Run("SelectContinuationFenceSelfTest.Run", () => SelectContinuationFenceSelfTest.Run());
SuiteLedger.Run("ActorMailboxRestartAtomicitySelfTest.Run", () => ActorMailboxRestartAtomicitySelfTest.Run());
SuiteLedger.Run("ActorFinalizationV1SelfTest.Run", () => ActorFinalizationV1SelfTest.Run());
SuiteLedger.Run("ActorMailboxAuthorizationPrioritySelfTest.Run", () => ActorMailboxAuthorizationPrioritySelfTest.Run());
SuiteLedger.Run("ActorMailboxPrivateDataSelfTest.Run", () => ActorMailboxPrivateDataSelfTest.Run());
SuiteLedger.Run("ActorArenaSelfTest.Run", () => ActorArenaSelfTest.Run());
SuiteLedger.Run("StateRegionLoanProvenanceSelfTest.Run", () => StateRegionLoanProvenanceSelfTest.Run());
SuiteLedger.Run("ActorIsolationAccessV1SelfTest.Run", () => ActorIsolationAccessV1SelfTest.Run());
SuiteLedger.Run("ActorShardColumnsSelfTest.Run", () => ActorShardColumnsSelfTest.Run());
SuiteLedger.Run("SelectArbiterSelfTest.Run", () => SelectArbiterSelfTest.Run());
SuiteLedger.Run("SelectableI64ChannelSelfTest.Run", () => SelectableI64ChannelSelfTest.Run());
SuiteLedger.Run("BoundedDemandI64PortSelfTest.Run", () => BoundedDemandI64PortSelfTest.Run()); // host scalar adapter; NOT source Flow<T> or Native AOT guest proof
SuiteLedger.Run("SelectableI64FutureSelfTest.Run", () => SelectableI64FutureSelfTest.Run());
SuiteLedger.Run("ActorDispatchDomainsSelfTest.Run", () => ActorDispatchDomainsSelfTest.Run());
SuiteLedger.Run("ActorDispatchAffinitySelfTest.Run", () => ActorDispatchAffinitySelfTest.Run());
SuiteLedger.Run("ActorRuntimeSelfTest.Run", () => ActorRuntimeSelfTest.Run());
SuiteLedger.Run("GuestCooperationBudgetSelfTest.Run", () => GuestCooperationBudgetSelfTest.Run()); // host-only fuel seam, no source lowering
SuiteLedger.Run("ActorRuntimeGracefulDrainSelfTest.Run", () => ActorRuntimeGracefulDrainSelfTest.Run()); // HOST only; not guest pipe lowering
SuiteLedger.Run("SupervisorDataFenceParitySelfTest.Run", () => SupervisorDataFenceParitySelfTest.Run()); // HOST only; stop-vs-send and sibling parity
SuiteLedger.Run("ActorPubSubSelfTest.Run", () => ActorPubSubSelfTest.Run());
SuiteLedger.Run("ActorPubSubTurnAuthorityTests.Run", () => ActorPubSubTurnAuthorityTests.Run());
SuiteLedger.Run("ActorPubSubByteQuotaTests.Run", () => ActorPubSubByteQuotaTests.Run());
SuiteLedger.Run("ActorPubSubSourceAdmissionTests.Run", () => ActorPubSubSourceAdmissionTests.Run());
SuiteLedger.Run("ActorPipeAdmissionTests.Run", () => ActorPipeAdmissionTests.Run()); // compiler gate only; no executable actor guest yet
SuiteLedger.Run("DirectionalValuePipeStructuredTests.Run", () => DirectionalValuePipeStructuredTests.Run()); // real typed scalar CFG/CIL, not Native AOT actor graph
SuiteLedger.Run("ActorPipeSourcePlanV1SelfTest.Run", () => ActorPipeSourcePlanV1SelfTest.Run()); // checked scalar CIL oracle, not actor delivery
SuiteLedger.Run("ActorEmitPipeContractV3SelfTest.Run", () => ActorEmitPipeContractV3SelfTest.Run()); // compiled-type contract ONLY, no source-emitted actor guest
SuiteLedger.Run("NativeTraceContinuationV1SelfTest.Run", () => NativeTraceContinuationV1SelfTest.Run()); // host-owned W3C scopes; not guest CIL instrumentation
SuiteLedger.Run("NativeTraceInstrumentationV1SelfTest.Run", () => NativeTraceInstrumentationV1SelfTest.Run()); // NativeAOT host AOT/JIT dispatch; no compiler or OTLP claim
SuiteLedger.Run("UniversalHotLoadV1SelfTest.Run", () => UniversalHotLoadV1SelfTest.Run());
SuiteLedger.Run("ActorFrameStackSelfTest.Run", () => ActorFrameStackSelfTest.Run()); // host-only actor logical frames; not guest/AOT evidence
SuiteLedger.Run("ActorGuestFrameGateSelfTest.Run", () => ActorGuestFrameGateSelfTest.Run()); // terminal compiled-guest frame seam, host-only
SuiteLedger.Run("ActorScalarFrameAbiSelfTest.Run", () => ActorScalarFrameAbiSelfTest.Run()); // verified CFG layout/native spill boundary, not guest execution
SuiteLedger.Run("BatchedCheckpointV1SelfTest.Run", () => BatchedCheckpointV1SelfTest.Run()); // host contract only; no compiled guest safepoints yet
SuiteLedger.Run("CfgActorScalarBoundaryPlanSelfTest.Run", () => CfgActorScalarBoundaryPlanSelfTest.Run()); // compiler-only verified CFG liveness; NOT guest CIL
SuiteLedger.Run("ActorCompiledCfgFrameSelfTest.Run", () => ActorCompiledCfgFrameSelfTest.Run()); // real .atto CFG on actor-native guest frames, interpreter only
SuiteLedger.Run("ProjectRootSourceTests.Run", () => ProjectRootSourceTests.Run()); // host-only resolver, not linked .NET source imports
SuiteLedger.Run("ActorNativeArenaSelfTest.Run", () => ActorNativeArenaSelfTest.Run());
SuiteLedger.Run("ActorNativeAggregateStoreTests.Run", () => ActorNativeAggregateStoreTests.Run()); // unmanaged per-actor aggregate values, not compiler guest parity
SuiteLedger.Run("NativeAggregateLayoutVerifierTests.Run", () => NativeAggregateLayoutVerifierTests.Run()); // immutable checked HIR layout and native ABI tag matching
SuiteLedger.Run("NativeInvertedF64LayoutPlanV1Tests.Run", () => NativeInvertedF64LayoutPlanV1Tests.Run()); // host-only checked F64 inverted geometry, NOT guest CIL
SuiteLedger.Run("ScopedPermissionPolicyTests.Run", () => ScopedPermissionPolicyTests.Run());
SuiteLedger.Run("AuthorizedTcpConnectorTests.Run", () => AuthorizedTcpConnectorTests.Run());

// Import parity is deliberately not claimed for the .NET scalar compiler.
// Each form must fail at lexical admission with a specific import diagnostic,
// before either typed IR verification or Native AOT CIL emission.
foreach (var path in new[] {
    "+/src/helper", "+src/helper", "@/src/helper", "pkg:math/src/helper", "./helper",
    "../helper", "common/helper", ".hidden/helper",
    "+/src//helper", "+/src/./helper", "+/src/../helper",
    "pkg:math/src/../helper", @"pkg:math\src\helper",
    "+/../outside", "+//src/helper", @"+/src\helper",
    "pkg:missing/helper", "+/nested/lib/child", "+/nested/parent-alias",
    "+/dangling/lib/child"
})
{
    try
    {
        _ = OresParser.Parse("import fnc helper from " + (char)34 + path +
            (char)34 + "; fnc main():int{return 42;}");
    }
    catch (FormatException ex) when
        (ex.Message.Contains("source imports require verified module graph lowering",
            StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported import was not rejected for the right reason: " + path);
}
// Every supported line separator ends a comment. Otherwise a single-file
// parser can emit an unrelated successful artifact while silently ignoring
// an import that begins on the next logical line.
foreach (var separator in new[] { "\r", "\r\n", "\n", "\u0085", "\u2028", "\u2029" })
{
    var withImport = "fnc main():int{return 42;} // comment" + separator +
        "import fnc helper from \"./other\";";
    foreach (var parse in new Action<string>[] {
        source => { _ = OresParser.Parse(source); },
        source => { _ = OresStructuredParser.Parse(source); }
    })
    {
        try { parse(withImport); }
        catch (FormatException ex) when
            (ex.Message.Contains("source imports require verified module graph lowering",
                StringComparison.Ordinal)) { continue; }
        throw new Exception("A line separator hid an import from a .NET parser");
    }
}
Require(OresParser.Parse("fnc main():int{return 42;} // import\r") is Literal,
    "CR-only trailing comment must not be interpreted as an import");

Require(OresParser.Parse("fnc main():int{return 42;} // import not code") is Literal,
    "import in a comment must not be treated as an import declaration");


foreach (var operation in new[] { "ref", "unref", "deref", "deref mut", "raw" })
{
    try { _ = OresParser.Parse($"fnc main():int{{return rt {operation} value;}}"); }
    catch (FormatException ex) when
        (ex.Message.Contains("is not valid Oreslang source",
            StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported pointer operation did not fail closed: rt " + operation);
}


foreach (var operation in new[] { "copy", "share", "take", "borrow", "mut borrow" })
{
    try { _ = OresParser.Parse($"fnc main():int{{return rt {operation} value;}}"); }
    catch (FormatException ex) when
        (ex.Message.Contains("requires typed actor-arena lowering",
            StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported ownership operation did not fail closed: rt " + operation);
}
try
{
    _ = OresParser.Parse("fnc main():int{return rt borrow mut value;}");
    throw new Exception("Legacy rt borrow mut spelling bypassed unsupported ownership gate");
}
catch (FormatException ex) when
    (ex.Message.Contains("'rt mut borrow' requires typed actor-arena lowering",
        StringComparison.Ordinal)) { }


foreach (var forbiddenSource in new[] {
    "fnc main():int{return &value;}",
    "fnc main():int{return &mut value;}",
    "fnc main():int{return *value;}",
    "fnc main():int{return rt borrow mut value;}",
    "fnc main():Pointer<int>{return value;}"
})
    Reject(() => OresParser.Parse(forbiddenSource),
        "pointer/reference spellings and legacy mutable-borrow syntax");

foreach (var invalid in new[] { "\0", "\ud800", "\udc00", "\ud800x" })
    Reject(() => OresParser.Parse("fnc main():int{return 1;} // " + invalid),
        "invalid encoding in ignored comment");
Require(OresParser.Parse("fnc main():int{return 1;} // \ud83d\ude00") is Literal,
    "valid surrogate pair in comment");

foreach (var division in new[] { "3/2", "4/2", "5/0", "-9223372036854775808/-1" })
{
    try { OresParser.Parse("fnc main():int{return " + division + ";}"); }
    catch (FormatException ex) when (ex.Message.Contains(
        "Checked integer division requires typed guest error lowering; unsupported in the i64 source subset",
        StringComparison.Ordinal)) { continue; }
    throw new Exception("Scalar source division must fail closed until typed guest error lowering exists");
}
// Explicit internal checked-i64 IR remains available; it is not source /.
foreach (var pair in new[] { (long.MinValue, -1L), (5L, 0L) })
{
    var divisionIr = OresIrLowering.Lower(new Binary('/', new Literal(pair.Item1), new Literal(pair.Item2)));
    try { OresIrReferenceEvaluator.Evaluate(divisionIr); }
    catch (OverflowException) when (pair.Item2 == -1) { continue; }
    catch (DivideByZeroException) when (pair.Item2 == 0) { continue; }
    throw new Exception("Internal checked-i64 division must preserve traps");
}

// The i64-only source frontend cannot invoke named functions. Recognize |>
 // as one token and reject every pipeline (including nested expressions)
 // before CIL emission. Never reinterpret it as bitwise-or or comparison.
foreach (var expr in new[] {
    "1 |> twice", "(1 |> twice)", "1 + 2 |> plus(3)",
    "1 |> Option.map(inc)", "1 |> Result.map_err(annotate)",
    "1 |> Option /*gap*/ . map(inc)",
    "1 |> Result /*one /*nested*/ end*/ . map_err(annotate)",
    "1 |> plus(2 |> Option.map(inc))"
})
{
    try { OresParser.Parse("fnc main():int{return " + expr + ";}"); }
    catch (FormatException ex) when (ex.Message.Contains("pipeline requires named callable lowering",
            StringComparison.OrdinalIgnoreCase)) { continue; }
    // Option/Result words are refused by the lexer (#328) before the
    // pipeline is seen. That is also fail-closed, but only accepted for the
    // inputs that actually name Option or Result.
    catch (FormatException ex) when ((expr.Contains("Option") || expr.Contains("Result")) &&
        ex.Message.StartsWith("Option/Result/trap requires verified tagged-sum CIL",
            StringComparison.Ordinal)) { continue; }
    throw new Exception("Unsupported value pipeline must fail closed: " + expr);
}
Require(OresParser.Parse("fnc main():int{return 1;} // 1 |> unsupported") is Literal,
    "pipe tokens in comments are not executable operators");
Require(OresParser.Parse("fnc main():int{return 1/*outer /*inner*/ end*/;}") is Literal,
    "nested block comments must not change a scalar literal");
Reject(() => OresParser.Parse("fnc main():int{return 1.foo;}"),
    "qualified member syntax without a pipeline is not admitted");
try
{
    OresParser.Parse("fnc main():int{return 1; /*unterminated");
    throw new Exception("Expected unterminated block comment diagnostic");
}
catch (FormatException ex) when (ex.Message.Contains("Unterminated block comment",
        StringComparison.Ordinal)) { }
Reject(() => OresParser.Parse("fnc main():int{return 1; /*".PadRight(150, '/') + "/*x*/;}"),
    "malformed unclosed nested comments");

// Refinement types are design-only on .NET. Until checked construction and
// invariant-preserving lowering exist, reject every proposed surface family
// rather than silently erasing constraints to the scalar base type.
Require(OresParser.Parse("fnc main():int{return 42;}") is Literal,
    "refinement rejection control must compile in the scalar subset");
foreach (var refinement in new[] {
    "@Size(min=1,max=32) type Username = string; fnc main():int{return 42;}",
    "type NonEmpty = string with length gt 0; fnc main():int{return 42;}",
    "type NonBlank = string where it.trim().length > 0; fnc main():int{return 42;}",
    "define newtype Username(string) with length gte 1; fnc main():int{return 42;}",
    "type Port = int with value gte 1 and value lte 65535; fnc main():int{return 42;}",
    "type Port = int with value >= 1 and value <= 65535; fnc main():int{return 42;}",
    "type Percentage = int with value gte 0 and value lte 100; fnc main():int{return 42;}",
    "type Percentage = int with value >= 0 and value <= 100; fnc main():int{return 42;}",
    "type Legacy = int with value ge 1; fnc main():int{return 42;}",
    "type Legacy = int with value le 10; fnc main():int{return 42;}",
    "type T = string with length gt 0 or length eq 10; fnc main():int{return 42;}"
})
{
    Reject(() => OresParser.Parse(refinement),
        "unsupported refinement syntax must fail closed before CIL emission");
}

var positive = OresParser.Parse("define pub fnc main() : int { return 2 + 3 * 4; }");
Require(positive is Binary { Operator: '+' }, "top-level expression shape");
Require(OresParser.Parse("define pub fnc main() -> int { return 2 + 3 * 4; }")
    is Binary { Operator: '+' }, "canonical formatter arrow");
Reject(() => OresParser.Parse("fnc main() - > int { return 1; }"), "split return arrow");
Reject(() => OresParser.Parse("fnc main() ->> int { return 1; }"), "malformed return arrow");
Require(OresParser.Parse("pub define fnc main():int {return -9223372036854775808;}") is Literal
    { Value: long.MinValue }, "signed minimum");
Require(OresParser.Parse("fnc main():int {return -(3 + 4);}") is Unary
    { Operator: '-' }, "parenthesized unary");

Reject(() => OresParser.Parse("fnc main():int{return foo;}"), "identifier");
Reject(() => OresParser.Parse("fnc main():int{return 3; } extra"), "trailing syntax");
Reject(() => OresParser.Parse("pub pub fnc main():int{return 3;}"), "duplicate pub");
Reject(() => OresParser.Parse("fnc main():int{return 9223372036854775808;}"), "i64 range");
Reject(() => OresParser.Parse("fnc main():int{return 1 @ 3;}"), "illegal character");
foreach (string real in new[] { "0.125", "1e10", "1E-10", "123.456d", "123d",
                               "1_000.5", "1_0e+2", "1_2d" })
    RejectDiagnostic(() => OresParser.Parse("fnc main():int{return " + real + ";}"),
        "Floating-point/decimal literal requires typed numeric lowering",
        "real/decimal literal must fail before token splitting: " + real);
Reject(() => OresParser.Parse("fnc main():int{return (1+2;}"), "unmatched parentheses");
 
// Java defines these as distinct structural contracts. Until .NET has typed
// shapes/loan checking and ordered match lowering, reject every source form.
foreach (var (name, source) in new (string Name, string Source)[] {
    ("callable modifier", "structural fnc main():int {return 1;}"),
    ("routine modifier", "structural routine main():int {return 1;}"),
    ("callable annotation", "@structural\nfnc main():int {return 1;}"),
    ("structural parameter", "fnc main(structural Shape value):int {return 1;}"),
    ("routine structural parameter", "routine main(structural Shape value):int {return 1;}"),
    ("canonical pattern arm", "fnc main():int {match 1 over on _ -> {return 1;} end}"),
    ("shape guard pattern", "fnc main():int {match 1 over on structural {x:int} v when true -> {return 1;} on _ -> {return 0;} end}"),
    ("value match", "fnc main():int {return match 1 over on _ -> {return 1;} end;}")
}) Reject(() => OresParser.Parse(source), "structural / match must fail closed: " + name);


// Typed OresIR stage-one verification: no forward SSA references,
 // arbitrary opcodes, type confusion, or mutable IR after verification.
var lowered = OresIrLowering.Lower(positive);
Require(lowered.Name == "main" && lowered.ResultType == IrValueType.I64,
    "typed IR function signature");
Require(lowered.Instructions.Count == 5 && lowered.ReturnId == 4,
    "typed IR SSA arithmetic lowering");
Require(lowered.Instructions[3].Opcode == IrOpcode.CheckedMultiply &&
        lowered.Instructions[4].Opcode == IrOpcode.CheckedAdd,
    "typed IR retains operator precedence");
Require(lowered.Instructions[4].Left == 0 &&
        lowered.Instructions[4].Right == 3,
    "typed IR result operands");
Require(OresIrReferenceEvaluator.Evaluate(lowered) == 14,
    "independent reference interpreter computes i64 precedence");

var immutableSource = new List<IrInstruction> {
    new(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 123)
};
var immutableVerified = OresIrVerifier.Verify(
    new IrFunction("snapshot", IrValueType.I64, immutableSource, 0));
immutableSource[0] = new IrInstruction(0, IrOpcode.ConstantI64,
    IrValueType.I64, Constant: 999);
Require(immutableVerified.Instructions[0].Constant == 123,
    "verified IR is immutable after caller mutation");

Reject(() => OresIrVerifier.Verify(new IrFunction("missing", IrValueType.I64,
    Array.Empty<IrInstruction>(), 0)), "IR rejects empty instruction list");
Reject(() => OresIrVerifier.Verify(new IrFunction("bad-name!", IrValueType.I64,
    immutableSource, 0)), "IR rejects invalid function name");
Reject(() => OresIrVerifier.Verify(new IrFunction("bad-type", IrValueType.Bool,
    immutableSource, 0)), "IR rejects unsupported result type");
Reject(() => OresIrVerifier.Verify(new IrFunction("bad-id", IrValueType.I64,
    new[] { new IrInstruction(1, IrOpcode.ConstantI64, IrValueType.I64, Constant: 1) },
    0)), "IR rejects noncontiguous SSA IDs");
Reject(() => OresIrVerifier.Verify(new IrFunction("forward", IrValueType.I64,
    new[] { new IrInstruction(0, IrOpcode.CheckedAdd, IrValueType.I64,
        Left: 1, Right: 1) }, 0)), "IR rejects forward SSA references");
Reject(() => OresIrVerifier.Verify(new IrFunction("opcode", IrValueType.I64,
    new[] { new IrInstruction(0, (IrOpcode)999, IrValueType.I64) }, 0)),
    "IR rejects unknown arithmetic opcodes");
Reject(() => OresIrVerifier.Verify(new IrFunction("wrong-type", IrValueType.I64,
    new[] { new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.Bool,
        Constant: 1) }, 0)), "IR rejects type confusion");
Reject(() => OresIrVerifier.Verify(new IrFunction("bad-return", IrValueType.I64,
    immutableSource, 1)), "IR rejects nonexistent return IDs");

var unaryIr = OresIrLowering.Lower(OresParser.Parse(
    "fnc main():int{return -(3 + 4); }"));
Require(unaryIr.Instructions[^1].Opcode == IrOpcode.CheckedSubtract &&
        unaryIr.Instructions[^1].Left.HasValue,
    "unary minus lowers with checked subtraction");
Require(OresIrReferenceEvaluator.Evaluate(unaryIr) == -7,
    "typed IR checked unary negation semantics");
var flatIr = OresIrLowering.Lower(OresParser.Parse(
    "fnc main():int{return " +
    string.Join("+", Enumerable.Repeat("1", 2048)) + ";}"));
Require(flatIr.Instructions.Count == 4095 && flatIr.ReturnId == 4094,
    "long left-associative arithmetic lowers iteratively to valid SSA");
Require(OresIrReferenceEvaluator.Evaluate(flatIr) == 2048,
    "long left-associative IR retains arithmetic semantics");

static void RejectIrOverflow(string source, bool divideByZero)
{
    var typed = OresIrLowering.Lower(OresParser.Parse(source));
    try
    {
        OresIrReferenceEvaluator.Evaluate(typed);
    }
    catch (DivideByZeroException) when (divideByZero)
    {
        return;
    }
    catch (OverflowException) when (!divideByZero)
    {
        return;
    }
    throw new Exception("Expected IR arithmetic exception: " + source);
}
RejectIrOverflow("fnc main():int{return 9223372036854775807 + 1;}", false);
RejectIrOverflow("fnc main():int{return 9223372036854775807 * 2;}", false);


RejectIrOverflow("fnc main():int{return -(-9223372036854775808);}", false);

// check and compile share exactly the same verifier instruction limit;
// oversized typed SSA cannot pass check and fail only during CIL emission.
Reject(() => OresIrLowering.Lower(OresParser.Parse(
    "fnc main():int{return " +
    string.Join("+", Enumerable.Repeat("1", 8193)) + ";}")),
    "OresIR rejects a source requiring more than 16384 CIL locals");



string folder = Path.Combine(Path.GetTempPath(), "oresnet-tests-" + Guid.NewGuid().ToString("N"));
try
{
    string generated = Path.Combine(folder, "OresGenerated.dll");
    CilEmitter.EmitLibrary(positive, generated);
    Require(File.Exists(generated), "assembly emission");
    var reproducible = Path.Combine(folder, "OresGenerated.repro.dll");
    CilEmitter.EmitLibrary(positive, reproducible);
    Require(File.ReadAllBytes(generated).AsSpan().SequenceEqual(File.ReadAllBytes(reproducible)),
        "generated CIL must be byte-for-byte deterministic");

    var illegalOutput = Path.Combine(folder, "OresGenerated.invalid.dll");
    Reject(() => CilEmitter.EmitLibrary(
        new Binary('%', new Literal(2), new Literal(3)), illegalOutput),
        "unknown AST opcode is rejected");
    Require(!File.Exists(illegalOutput), "failed lowering must not publish a partial DLL");


    // Compiler-time metadata inspection only, never Assembly.Load or Reflection.Emit.
    using var assembly = AssemblyDefinition.ReadAssembly(generated);
    var entry = assembly.MainModule.Types.Single(t =>
        t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
    Require(entry.IsStatic && entry.IsPublic && entry.ReturnType.MetadataType == MetadataType.Int64,
        "static entry signature");
    // The i64 return is encoded with the ECMA-335 primitive ELEMENT_TYPE_I8,
    // not an AssemblyRef token. Test that separately from the TypeRef scope.
    Require(assembly.MainModule.AssemblyReferences.Any(r => r.Name == "System.Runtime"),
        "generated CIL references the target framework");
    Require(entry.DeclaringType.BaseType?.Scope is AssemblyNameReference
        { Name: "System.Runtime" }, "System.Object TypeRef resolves via System.Runtime");
    Require(entry.DeclaringType.BaseType?.MetadataType == MetadataType.Object,
        "System.Object CIL primitive type");

    var ops = entry.Body.Instructions.Select(i => i.OpCode.Code).ToArray();
    Require(ops.Contains(Code.Add_Ovf) && ops.Contains(Code.Mul_Ovf), "checked CIL operations");
    Require(ops[^1] == Code.Ret, "CIL return");
    Require(entry.Body.MaxStackSize is >= 2 and <= 256, "CIL stack bounds");
    // The original direct AST path remains a separate reference implementation
    // until real .NET builds confirm the new production OresIR path.
    Require(CilReferenceEvaluator.Evaluate(entry) ==
        OresIrReferenceEvaluator.Evaluate(lowered),
        "legacy AST CIL matches verified OresIR semantics");

    var irGenerated = Path.Combine(folder, "OresGenerated.ir.dll");
    CilEmitter.EmitLibrary(lowered, irGenerated);
    using var irAssembly = AssemblyDefinition.ReadAssembly(irGenerated);
    var irEntry = irAssembly.MainModule.Types.Single(t =>
        t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
    Require(irEntry.Body.Variables.Count == lowered.Instructions.Count,
        "OresIR CIL has one typed local for every SSA definition");
    Require(irEntry.Body.Variables.All(v => v.VariableType.MetadataType == MetadataType.Int64),
        "OresIR local variable signatures are all i64");
    Require(irEntry.Body.MaxStackSize == 2, "SSA lowering uses a measured two-slot stack");
    Require(CilReferenceEvaluator.Evaluate(irEntry) == 14,
        "verified SSA CIL retains arithmetic semantics");
    Require(irEntry.Body.Instructions.Count(i => i.OpCode.Code == Code.Add_Ovf) == 1 &&
            irEntry.Body.Instructions.Count(i => i.OpCode.Code == Code.Mul_Ovf) == 1,
        "OresIR emits checked CIL operations");

    var irRepro = Path.Combine(folder, "OresGenerated.ir.repro.dll");
    CilEmitter.EmitLibrary(lowered, irRepro);
    Require(File.ReadAllBytes(irGenerated).AsSpan().SequenceEqual(File.ReadAllBytes(irRepro)),
        "verified IR PE emission is byte-for-byte deterministic");

    // Both spellings must share the verified integer-XOR path. These
    // reference interpreters and PE inspections are not CLR/NativeAOT runs.
    foreach (var (expression, expected) in new (string, long)[] {
        ("12 ^^ 10", 6),
        ("(-9223372036854775807 - 1) ^^ -1", long.MaxValue),
        ("9223372036854775807 ^^ -1", long.MinValue),
        ("-9223372036854775808 ^^ -9223372036854775808", 0),
        ("4294967296 ^^ 1", 4294967297L),
        ("9007199254740993 ^^ 9007199254740992", 1),
        ("5 + 6 ^^ 4", 15),
        ("11 ^^ 4 ^^ 7", 8),
        ("(12 ^^ 10) * 7", 42),
        ("Integer.bit_xor(12, 10)", 6)
    })
    {
        var xorAst = OresParser.Parse($"fnc main():int{{return {expression};}}");
        var xorIr = OresIrLowering.Lower(xorAst);
        Require(xorIr.Instructions.Any(op => op.Opcode == IrOpcode.BitXor),
            "verified integer XOR opcode: " + expression);
        Require(OresIrReferenceEvaluator.Evaluate(xorIr) == expected,
            "integer XOR reference result: " + expression);
        foreach (bool directAst in new[] { false, true })
        {
            var xorPath = Path.Combine(folder, $"OresGenerated.xor.{Guid.NewGuid():N}.dll");
            if (directAst) CilEmitter.EmitLibrary(xorAst, xorPath);
            else CilEmitter.EmitLibrary(xorIr, xorPath);
            using var xorAssembly = AssemblyDefinition.ReadAssembly(xorPath);
            var xorEntry = xorAssembly.MainModule.Types.Single(t =>
                t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
            Require(xorEntry.Body.Instructions.Any(i => i.OpCode.Code == Code.Xor),
                "actual emitted CIL xor opcode: " + expression);
            Require(CilReferenceEvaluator.Evaluate(xorEntry) == expected,
                "emitted CIL reference result: " + expression);
        }
    }
    foreach (string invalid in new[] {
        "return 12 ^ 10;", "return 12 ^ ^ 10;",
        "return 12 ^/* gap */^ 10;", "return 12 ^^= 10;",
        "return true ^^ false;", "return 12 ^^ true;",
        "let int x = 12; x ^^= 10; return x;",
        "val int x = 12; x ^^= 10; return x;"
    })
        Reject(() => OresParser.Parse($"fnc main():int{{{invalid}}}"),
            "unsupported scalar XOR source: " + invalid);

    // Compare the independent IR reference interpreter with the emitted CIL
    // for normal arithmetic, divide-by-zero and signed overflow.
    var samples = new[] {
        "fnc main():int{return -123;}",
        "fnc main():int{return +1;}",
        "fnc main():int{return (8-3)*5 + 2;}",
        "fnc main():int{return 100-(3+2) - 19;}",
        "fnc main():int{return -(3 * (4-5));}",
        "fnc main():int{return -9223372036854775808;}",
        "fnc main():int{return 9223372036854775807-1;}",
        "fnc main():int{return 3*4-2*5-7;}"
    };
    for (int i = 0; i < samples.Length; i++)
    {
        var fixtureAst = OresParser.Parse(samples[i]);
        var typedFixture = OresIrLowering.Lower(fixtureAst);
        var fixturePath = Path.Combine(folder, $"OresGenerated.fixture.{i}.dll");
        CilEmitter.EmitLibrary(typedFixture, fixturePath);
        using var fixtureAssembly = AssemblyDefinition.ReadAssembly(fixturePath);
        var fixtureEntry = fixtureAssembly.MainModule.Types.Single(t =>
            t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
        Require(CilReferenceEvaluator.Evaluate(fixtureEntry) ==
            OresIrReferenceEvaluator.Evaluate(typedFixture),
            $"differential i64 fixture {i}");
    }

    var errors = new[] {
        ("fnc main():int{return 9223372036854775807+1;}", false),
        ("fnc main():int{return -(-9223372036854775808);}", false)
    };
    for (int i = 0; i < errors.Length; i++)
    {
        var (source, divideZero) = errors[i];
        var irError = OresIrLowering.Lower(OresParser.Parse(source));
        var errorPath = Path.Combine(folder, $"OresGenerated.error.{i}.dll");
        CilEmitter.EmitLibrary(irError, errorPath);
        using var errorAssembly = AssemblyDefinition.ReadAssembly(errorPath);
        var errorEntry = errorAssembly.MainModule.Types.Single(t =>
            t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
        try
        {
            _ = CilReferenceEvaluator.Evaluate(errorEntry);
            throw new Exception($"Expected checked arithmetic error fixture {i}");
        }
        catch (DivideByZeroException) when (divideZero) { }
        catch (OverflowException) when (!divideZero) { }
    }

    var reusedIr = OresIrVerifier.Verify(new IrFunction("reuse", IrValueType.I64,
        new[] {
            new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 7),
            new IrInstruction(1, IrOpcode.CheckedAdd, IrValueType.I64, Left: 0, Right: 0),
            new IrInstruction(2, IrOpcode.CheckedMultiply, IrValueType.I64, Left: 1, Right: 1),
            new IrInstruction(3, IrOpcode.ConstantI64, IrValueType.I64, Constant: 99)
        }, 2));
    var reusedPath = Path.Combine(folder, "OresGenerated.reuse.dll");
    CilEmitter.EmitLibrary(reusedIr, reusedPath);
    using var reusedAssembly = AssemblyDefinition.ReadAssembly(reusedPath);
    var reusedMethod = reusedAssembly.MainModule.Types.Single(t =>
        t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
    Require(CilReferenceEvaluator.Evaluate(reusedMethod) == 196 &&
        OresIrReferenceEvaluator.Evaluate(reusedIr) == 196,
        "shared SSA operands and unused definitions preserve semantics");


    // Flat left-associated expressions are valid without recursive emitter
    // stack overflow; 2048 additions should require only a small CIL stack.
    var longSource = "fnc main():int{return " +
        string.Join("+", Enumerable.Repeat("1", 2048)) + ";}";
    var deepFlat = Path.Combine(folder, "OresGenerated.flat.dll");
    CilEmitter.EmitLibrary(OresParser.Parse(longSource), deepFlat);
    using var flatAssembly = AssemblyDefinition.ReadAssembly(deepFlat);
    var flatMethod = flatAssembly.MainModule.Types.Single(t =>
        t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
    Require(flatMethod.Body.MaxStackSize <= 3, "flat expression stack bound");
    Require(flatMethod.Body.Instructions.Count(i => i.OpCode.Code == Code.Add_Ovf) == 2047,
        "flat expression lowering");
    Require(flatMethod.Body.Instructions.Last().OpCode.Code == Code.Ret,
        "flat expression must have terminal return");
    var longIrPath = Path.Combine(folder, "OresGenerated.flat.ir.dll");
    CilEmitter.EmitLibrary(flatIr, longIrPath);
    using var longIrAssembly = AssemblyDefinition.ReadAssembly(longIrPath);
    var longIrMethod = longIrAssembly.MainModule.Types.Single(t =>
        t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
    Require(longIrMethod.Body.Variables.Count == 4095 &&
        longIrMethod.Body.MaxStackSize <= 2,
        "4,095 SSA values are lowered with bounded CIL stack");
    Require(CilReferenceEvaluator.Evaluate(longIrMethod) == 2048,
        "4,095-value CIL agrees with independent reference semantics");



    // Artificially assembled right-deep trees cannot demand arbitrary CIL stack.
    Expression pathological = new Literal(1);
    for (var i = 0; i < 258; i++)
        pathological = new Binary('+', new Literal(1), pathological);
    Reject(() => CilEmitter.EmitLibrary(pathological,
        Path.Combine(folder, "OresGenerated.pathological.dll")), "CIL stack budget");

}
finally
{
    if (Directory.Exists(folder)) Directory.Delete(folder, true);
}

static void RequireInvalidLimit(Action action, string name)
{
    try
    {
        action();
    }
    catch (ArgumentOutOfRangeException ex) when (ex.ParamName == name)
    {
        return;
    }
    throw new Exception("Expected invalid mailbox parameter: " + name);
}
RequireInvalidLimit(() => new ActorMailbox(0), "id");
RequireInvalidLimit(() => new ActorMailbox(1, maxMessages: 0), "maxMessages");
RequireInvalidLimit(() => new ActorMailbox(1, maxQueuedBytes: 0), "maxQueuedBytes");

var mailbox = new ActorMailbox(42, maxMessages: 1, maxQueuedBytes: 4);
var before = mailbox.CurrentRef;
var value = new byte[] { 1, 2, 3 };
mailbox.Send(before, value);
value[0] = 99;
InvalidSend(() => mailbox.Send(before, value), "bounded queue");
Require(mailbox.TryReceive(out var copy) && copy is not null && copy[0] == 1,
    "mailbox owns payload bytes");
Require(!mailbox.TryReceive(out _), "queue drained");
// A different mailbox cannot spoof even a matching numeric actor ID/generation.
var wrongActor = new ActorMailbox(43, maxMessages: 1, maxQueuedBytes: 4);
InvalidSend(() => mailbox.Send(wrongActor.CurrentRef, value), "wrong actor");
var duplicateActor = new ActorMailbox(42, maxMessages: 1, maxQueuedBytes: 4);
InvalidSend(() => mailbox.Send(duplicateActor.CurrentRef, value),
    "same numeric ID and generation must not forge mailbox capability");
Require(!before.ToString().Contains("Nonce", StringComparison.OrdinalIgnoreCase),
    "actor reference string must not disclose nonce");
mailbox.Stop();
InvalidSend(() => mailbox.Send(before, value), "stopped");
var after = mailbox.Restart();
Require(after.Generation > before.Generation, "new generation");
Require(after != before, "restart rotates local actor capability");
Require(after.Id == before.Id, "restart preserves actor identity");
InvalidSend(() => mailbox.Send(default, value), "default actor ref must be rejected");
Require(after.ToString().Contains("Generation", StringComparison.Ordinal),
    "actor ref diagnostics retain safe generation field");
InvalidSend(() => mailbox.Send(duplicateActor.CurrentRef, value),
    "other mailbox capability remains invalid after restart");
InvalidSend(() => mailbox.Send(before, value), "stale reference");
mailbox.Send(after, value);
Require(mailbox.QueuedMessages == 1, "new generation send");
mailbox.Stop();
Require(mailbox.QueuedMessages == 0, "stop clears messages");
var concurrent = new ActorMailbox(99, maxMessages: 200, maxQueuedBytes: 200);
var concurrentRef = concurrent.CurrentRef;
Parallel.For(0, 200, i =>
{
    concurrent.Send(concurrentRef, new byte[] { (byte)i });
});
Require(concurrent.QueuedMessages == 200, "linearizable concurrent sends");
var seen = new bool[200];
for (int i = 0; i < 200; i++)
{
    Require(concurrent.TryReceive(out var received) && received is not null,
        "concurrent receive");
    seen[received![0]] = true;
}
Require(seen.All(x => x) && concurrent.QueuedMessages == 0,
    "concurrent delivery exactly once");

// Reflection is used ONLY by this managed test executable. It is not part of
// the Native AOT runtime: inspect the queued owned array after eviction.
static byte[] PendingOwnedBuffer(ActorMailbox actor)
{
    var field = typeof(ActorMailbox).GetField("_messages",
        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
    var messages = field?.GetValue(actor) as System.Collections.IEnumerable;
    Require(messages is not null && actor.QueuedMessages == 1,
        "mailbox test can inspect exactly one pending envelope");
    var iterator = messages!.GetEnumerator();
    Require(iterator.MoveNext(), "mailbox test has a pending envelope");
    var envelope = iterator.Current;
    Require(envelope is not null && !iterator.MoveNext(),
        "mailbox test has exactly one pending envelope");
    var envelopeType = envelope!.GetType();
    var flags = System.Reflection.BindingFlags.Instance |
        System.Reflection.BindingFlags.Public;
    var isControl = envelopeType.GetProperty("IsControl", flags)?.GetValue(envelope);
    Require(isControl is bool control && !control,
        "mailbox test inspects a USER envelope, never scheduler control");
    var owned = envelopeType.GetProperty("Payload", flags)?.GetValue(envelope) as byte[];
    Require(owned is not null, "mailbox test captures owned USER payload");
    return owned!;
}

var originalInput = new byte[] { 9, 8, 7, 6 };
var stopActor = new ActorMailbox(101);
stopActor.Send(stopActor.CurrentRef, originalInput);
var pendingOnStop = PendingOwnedBuffer(stopActor);
Require(!ReferenceEquals(originalInput, pendingOnStop), "send makes an owned copy");
stopActor.Stop();
Require(pendingOnStop.All(b => b == 0), "stop zeroizes undelivered bytes");
Require(originalInput.SequenceEqual(new byte[] { 9, 8, 7, 6 }),
    "stop never wipes sender input");

var restartActor = new ActorMailbox(102);
restartActor.Send(restartActor.CurrentRef, originalInput);
var pendingOnRestart = PendingOwnedBuffer(restartActor);
var stale = restartActor.CurrentRef;
restartActor.Restart();
Require(pendingOnRestart.All(b => b == 0), "restart zeroizes undelivered bytes");
InvalidSend(() => restartActor.Send(stale, originalInput),
    "restart rejects previously valid sender capability");
Require(restartActor.QueuedMessages == 0, "restart clears pending messages");



int count = 0;
Require(await RuntimeHost.ExecuteAsync(() => { count++; return 7; }) == 0 && count == 1,
    "runtime host invokes entry once");
Require(await RuntimeHost.ExecuteAsync(() => throw new OverflowException()) == 70,
    "overflow error returned");
Require(await RuntimeHost.ExecuteAsync(() => throw new DivideByZeroException()) == 70,
    "divide zero error returned");

SuiteLedger.Run("ActorCooperationMeterTests.Run", () => ActorCooperationMeterTests.Run()); // host-only, not compiled guest preemption
SuiteLedger.Run("ManagedSourceEmitterTests.Run", () => ManagedSourceEmitterTests.Run());
SuiteLedger.Run("SourceI64Conformance.Run", () => SourceI64Conformance.Run());
SuiteLedger.Run("HpcFinanceRiskHostParityTests.Run", () => HpcFinanceRiskHostParityTests.Run()); // host oracle + source rejection, not .NET f64 guest parity
SuiteLedger.Run("SharedScalarParityConformance.Run", () => SharedScalarParityConformance.Run());
SuiteLedger.Run("AttoXpScalarParityTests.Run", () => AttoXpScalarParityTests.Run()); // pinned .atto scalar IR + CIL evaluator only
SuiteLedger.Run("CfgVerifierTests.Run", () => CfgVerifierTests.Run());
SuiteLedger.Run("CfgCilStressTests.Run", () => CfgCilStressTests.Run());
SuiteLedger.Run("NominalReceiverMethodSlotTests.Run", () => NominalReceiverMethodSlotTests.Run());
SuiteLedger.Run("OwnedNominalCatchSelectTests.Run", () => OwnedNominalCatchSelectTests.Run());
SuiteLedger.Run("OwnedNominalChannelImmediateTests.Run", () => OwnedNominalChannelImmediateTests.Run());
SuiteLedger.Run("OwnedNominalTaskValueTests.Run", () => OwnedNominalTaskValueTests.Run());
SuiteLedger.Run("OwnedNominalThreadTests.Run", () => OwnedNominalThreadTests.Run());
SuiteLedger.Run("OwnedNominalProtocolTests.Run", () => OwnedNominalProtocolTests.Run());
SuiteLedger.Run("OwnedNominalLambdaTests.Run", () => OwnedNominalLambdaTests.Run());
SuiteLedger.Run("GeneralActorMigrationBlockTests.Run", () => GeneralActorMigrationBlockTests.Run());
SuiteLedger.Run("OwnedNominalSuspendingLoanTests.Run", () => OwnedNominalSuspendingLoanTests.Run());
SuiteLedger.Run("OwnedNominalControlMoveTests.Run", () => OwnedNominalControlMoveTests.Run());
SuiteLedger.Run("OwnedNominalLocalAuthorityTests.Run", () => OwnedNominalLocalAuthorityTests.Run());
SuiteLedger.Run("OwnedNominalInterfaceTests.Run", () => OwnedNominalInterfaceTests.Run());
SuiteLedger.Run("OwnedNominalParameterOrderTests.Run", () => OwnedNominalParameterOrderTests.Run());
SuiteLedger.Run("OwnedNominalReservedNameTests.Run", () => OwnedNominalReservedNameTests.Run());
SuiteLedger.Run("OwnedNominalGenericTests.Run", () => OwnedNominalGenericTests.Run());
SuiteLedger.Run("OwnedNominalPairTests.Run", () => OwnedNominalPairTests.Run());
SuiteLedger.Run("OwnedNominalInvertedTests.Run", () => OwnedNominalInvertedTests.Run());
SuiteLedger.Run("OwnedNominalDoubleTests.Run", () => OwnedNominalDoubleTests.Run());
SuiteLedger.Run("OwnedNominalErrorClassTests.Run", () => OwnedNominalErrorClassTests.Run());
SuiteLedger.Run("OwnedNominalArrowTests.Run", () => OwnedNominalArrowTests.Run());
SuiteLedger.Run("OwnedNominalCallSiteOwnershipTests.Run", () => OwnedNominalCallSiteOwnershipTests.Run());
SuiteLedger.Run("OwnedNominalReceivedMailTests.Run", () => OwnedNominalReceivedMailTests.Run());
SuiteLedger.Run("OwnedNominalUnusedResultTests.Run", () => OwnedNominalUnusedResultTests.Run());
SuiteLedger.Run("OwnedNominalNamespaceImportTests.Run", () => OwnedNominalNamespaceImportTests.Run());
SuiteLedger.Run("SharedLibraryImportTests.Run", () => SharedLibraryImportTests.Run());
SuiteLedger.Run("OwnedNominalLifetimeTests.Run", () => OwnedNominalLifetimeTests.Run());
SuiteLedger.Run("OwnedNominalBorrowReportTests.Run", () => OwnedNominalBorrowReportTests.Run());
SuiteLedger.Run("OwnedNominalTcpSourceTests.Run", () => OwnedNominalTcpSourceTests.Run());
SuiteLedger.Run("OwnedNominalTaskCooperationTests.Run", () => OwnedNominalTaskCooperationTests.Run());
SuiteLedger.Run("SupervisorStopLedgerSelfTest.Run", () => SupervisorStopLedgerSelfTest.Run());
// The canonical Atto telemetry syntax is not an ordinary CIL call.
// Both public frontends must reject it *specifically* until exception-safe
// compiler lowering and NativeAOT runtime attachment are actually present.
foreach (string source in new[] {
    "fnc main():int{using telemetry.span() as span {return 42;}}",
    "fnc main():int{using/*nested*/telemetry./*separator*/span() as span{return 42;}}"
})
{
    RejectDiagnostic(() => OresParser.Parse(source), "E_TELEMETRY_SCOPE_UNSUPPORTED",
        "scalar compiler cannot silently accept telemetry using syntax");
    RejectDiagnostic(() => OresStructuredParser.Parse(source), "E_TELEMETRY_SCOPE_UNSUPPORTED",
        "structured compiler cannot silently accept telemetry using syntax");
}
Require(OresStructuredParser.Parse(
    "fnc main():int{/* using telemetry.span() as span {} */return 42;}").Body.Count == 1,
    "commented telemetry syntax cannot affect NativeAOT admission");
SuiteLedger.Run("StructuredSourceTests.Run", () => StructuredSourceTests.Run());
SuiteLedger.Run("ActorDeclarationAstSelfTest.Run", () => ActorDeclarationAstSelfTest.Run()); // parsed-only typed actor declarations; not executable actor lowering
SuiteLedger.Run("StructuredCfgLoweringTests.Run", () => StructuredCfgLoweringTests.Run());
SuiteLedger.Run("AttoEqualityNativeAotCandidateTests.Run", () => AttoEqualityNativeAotCandidateTests.Run());
SuiteLedger.Run("StructuredStaticAbiTests.Run", () => StructuredStaticAbiTests.Run());
SuiteLedger.Run("NominalEnumV1GuestTests.Run", () => NominalEnumV1GuestTests.Run()); // verified .atto enum source -> real CFG/CIL; native execution separately
SuiteLedger.Run("NominalEnumFunctionV2GuestTests.Run", () => NominalEnumFunctionV2GuestTests.Run()); // source-nominal arg/result -> actual private MethodDef call
SuiteLedger.Run("ExplicitReturnFlowTests.Run", () => ExplicitReturnFlowTests.Run()); // nonvoid explicit + void fallthrough CIL proof
SuiteLedger.Run("StaticFactsV0Tests.Run", () => StaticFactsV0Tests.Run());
SuiteLedger.Run("ToolHooksCapabilitiesV1Tests.Run", () => ToolHooksCapabilitiesV1Tests.Run());
SuiteLedger.Run("CoverageCilV1Tests.Run", () => CoverageCilV1Tests.Run());
SuiteLedger.Run("ValueBoundaryTests.Run", () => ValueBoundaryTests.Run());
SuiteLedger.Run("CpuGpuExecutionGraphTests.Run", () => CpuGpuExecutionGraphTests.Run());
SuiteLedger.Run("AttoStdlibShardRouteGuestTests.Run", () => AttoStdlibShardRouteGuestTests.Run()); // shared stdlib/core/shard_route.atto compiled to CIL
SuiteLedger.Run("AttoHotDeployContractV1Tests.Run", () => AttoHotDeployContractV1Tests.Run()); // shared contracts/v1/hot-deploy vectors
SuiteLedger.Finish();
Console.WriteLine("Oreslang .NET bootstrap, CFG verifier, CIL stress and structured source tests passed");


/// <summary>
/// Runs each top-level suite and records a failure instead of aborting, so
/// one broken suite cannot hide regressions in every suite after it. Inline
/// checks between suites still fail fast. <see cref="Finish"/> prints the
/// ledger and exits nonzero when any suite failed.
/// </summary>
static class SuiteLedger
{
    private static readonly List<(string Name, Exception Error)> Failures = new();
    private static int ran;

    public static void Run(string name, Action suite)
    {
        ran++;
        try { suite(); }
        catch (Exception error)
        {
            Failures.Add((name, error));
            Console.Error.WriteLine($"SUITE_FAILED {name}: {error.GetType().Name}: {error.Message}");
        }
    }

    public static void Finish()
    {
        Console.WriteLine($"SUITE_LEDGER ran={ran} failed={Failures.Count}");
        if (Failures.Count == 0) return;
        foreach ((string name, Exception error) in Failures)
            Console.Error.WriteLine($"  FAILED {name}: {error.Message.Split('\n')[0]}");
        Environment.Exit(1);
    }
}
