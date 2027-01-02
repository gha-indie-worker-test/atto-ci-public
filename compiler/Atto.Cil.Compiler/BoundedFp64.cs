using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text;

namespace Atto.Cil.Compiler;

// Hosted, explicit FP64 profile. The only storage is a fresh managed
// double[] per call. No unsafe memory, external calls or source interpolation.
internal sealed partial class Parser
{
    internal static int RunBoundedFp64(string[] args)
    {
        try
        {
            if (args.Length != 3 || !args[1].EndsWith(".atto", StringComparison.Ordinal) ||
                !args[2].EndsWith(".dll", StringComparison.Ordinal))
                throw new CompilerError("E_USAGE", "--bounded-fp64-cil-v1 input.atto output.dll");
            if (new FileInfo(args[1]).Length > 65536)
                throw new CompilerError("E_SOURCE_LIMIT", "64 KiB source limit");
            string source = File.ReadAllText(args[1], new UTF8Encoding(false, true));
            var bytes = new Parser(source, countedReady: true, boundedFp64: true).BoundedFp64();
            string destination = Path.GetFullPath(args[2]);
            string tmp = destination + "." + Guid.NewGuid().ToString("N") + ".tmp";
            bool own = false;
            try
            {
                using (var file = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    own = true;
                    bytes.WriteContentTo(file);
                    file.Flush(true);
                }
                File.Move(tmp, destination, false);
                own = false;
            }
            finally { if (own) File.Delete(tmp); }
            return 0;
        }
        catch (CompilerError e) { Console.Error.WriteLine(e.Code + ": " + e.Message); return 2; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or DecoderFallbackException)
        {
            Console.Error.WriteLine("E_IO: " + e.Message);
            return 3;
        }
    }

    private BlobBuilder BoundedFp64()
    {
        CompilerError Bad(string code = "E_LAYOUT_SYNTAX") => new(code, $"FP64 token {_position}");
        void Need(string s) { if (!Eat(s)) throw Bad(); }
        string Binding()
        {
            if (Peek is "_" or "if" or "then" or "else" or "fi" or "while" or "for" or "eq" or "neq" or "void")
                throw Bad("E_RESERVED");
            return Name();
        }
        long Integer()
        {
            bool neg = Eat("-");
            if (Peek.Length == 0 || !char.IsAsciiDigit(Peek[0]) ||
                !long.TryParse((neg ? "-" : "") + Peek, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out long n)) throw Bad("E_LAYOUT_TYPE");
            _position++;
            return n;
        }
        // The common scanner emits digit groups and the dot separately.
        // Check their original offsets so '1 . 5' cannot turn into 1.5.
        double Number()
        {
            bool neg = Eat("-");
            int i = _position;
            if (i + 2 >= _tokens.Count || !char.IsAsciiDigit(Peek[0]) || _tokens[i + 1] != "." ||
                !char.IsAsciiDigit(_tokens[i + 2][0])) throw Bad("E_LAYOUT_TYPE");
            int start = _offsets[i], end = _offsets[i + 2];
            while (end < _source.Length && (char.IsAsciiDigit(_source[end]) || _source[end] == '_')) end++;
            string raw = _source[start..end].Replace("_", "", StringComparison.Ordinal);
            if (raw != Peek + "." + _tokens[i + 2] ||
                !double.TryParse(raw, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out double n) ||
                !double.IsFinite(n)) throw Bad("E_LAYOUT_TYPE");
            _position += 3;
            return neg ? -n : n;
        }

        Eat("pub"); Need("fnc");
        bool probe = Eat("probe");
        if (!probe) Need("main");
        Need("(");
        string? selector = null;
        if (probe) { Need("int"); selector = Binding(); }
        Need(")"); if (!Eat(":")) Need("->"); Need("int"); Need("{");
        Need("val"); Need("Array"); Need("<"); Need("float"); Need(">");
        string owner = Binding();
        if (owner == selector) throw Bad("E_RESERVED");
        Need("="); Need("[");
        var cells = new List<double>();
        while (!Eat("]"))
        {
            if (cells.Count == 256) throw Bad("E_SOURCE_LIMIT");
            cells.Add(Number());
            if (!Eat(",")) { Need("]"); break; }
        }
        Need(";");

        var md = new MetadataBuilder();
        var stream = new BlobBuilder();
        var bodies = new MethodBodyStreamEncoder(stream);
        var id = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(_source)).AsSpan(0, 16));
        var assembly = "AttoFp64" + id.ToString("N");
        md.AddModule(0, md.GetOrAddString(assembly + ".dll"), md.GetOrAddGuid(id), default, default);
        md.AddAssembly(md.GetOrAddString(assembly), new Version(1, 0, 0, 0), default, default, 0, AssemblyHashAlgorithm.None);
        var runtime = md.AddAssemblyReference(md.GetOrAddString("System.Runtime"), new Version(8, 0, 0, 0), default,
            md.GetOrAddBlob(new byte[]{0xb0,0x3f,0x5f,0x7f,0x11,0xd5,0x0a,0x3a}), default, default);
        TypeReferenceHandle SystemType(string name) =>
            md.AddTypeReference(runtime, md.GetOrAddString("System"), md.GetOrAddString(name));
        var obj = SystemType("Object");
        var cell = SystemType("Double");
        var locals = new BlobBuilder();
        new BlobEncoder(locals).LocalVariableSignature(1).AddVariable().Type().SZArray().Double();
        var sig = md.AddStandaloneSignature(md.GetOrAddBlob(locals));
        var il = new InstructionEncoder(new BlobBuilder(), new ControlFlowBuilder());
        il.LoadConstantI4(cells.Count); il.OpCode(ILOpCode.Newarr); il.Token(cell); il.StoreLocal(0);
        for (int i = 0; i < cells.Count; i++)
        {
            il.LoadLocal(0); il.LoadConstantI4(i); il.LoadConstantR8(cells[i]); il.OpCode(ILOpCode.Stelem_r8);
        }

        void Cell(bool read)
        {
            Need(owner);
            bool getter = read && Eat(".");
            if (getter) { Need("get"); Need("("); } else Need("[");
            il.LoadLocal(0);
            if (selector != null && Eat(selector))
            {
                // Unsigned i64 comparison includes negative inputs. Select -1
                // on failure so the CLR's checked array access traps. Never
                // narrow an unchecked index or hoist a fault ahead of a guard.
                var valid = il.DefineLabel();
                var done = il.DefineLabel();
                il.LoadArgument(0); il.LoadConstantI8(cells.Count); il.Branch(ILOpCode.Blt_un, valid);
                il.LoadConstantI4(-1); il.Branch(ILOpCode.Br, done);
                il.MarkLabel(valid); il.LoadArgument(0); il.OpCode(ILOpCode.Conv_i4);
                il.MarkLabel(done);
            }
            else
            {
                long index = Integer();
                if (index < 0 || index >= cells.Count) throw Bad("E_LAYOUT_BOUNDS");
                il.LoadConstantI4((int)index);
            }
            Need(getter ? ")" : "]");
            if (read) il.OpCode(ILOpCode.Ldelem_r8);
        }

        int nodes = 0;
        void Spend() { if (++nodes > 128) throw Bad("E_SOURCE_LIMIT"); }
        void Expr(int depth = 0, int min = 0)
        {
            if (depth >= 32) throw Bad("E_SOURCE_LIMIT");
            Spend();
            if (Eat("-")) { Expr(depth + 1, 3); il.OpCode(ILOpCode.Neg); }
            else if (Eat("(")) { Expr(depth + 1); Need(")"); }
            else if (Peek == owner) Cell(true);
            else il.LoadConstantR8(Number());
            while (true)
            {
                string op = Peek;
                int prec = op == "*" ? 2 : op is "+" or "-" ? 1 : 0;
                if (prec == 0 || prec < min) return;
                Spend(); _position++;
                Expr(depth + 1, prec + 1);
                il.OpCode(op == "*" ? ILOpCode.Mul : op == "+" ? ILOpCode.Add : ILOpCode.Sub);
            }
        }

        int steps = 0;
        while (!Eat("return"))
        {
            if (++steps > 1024) throw Bad("E_SOURCE_LIMIT");
            nodes = 0;
            bool prefix = Eat("do");
            if (prefix || Eat("if"))
            {
                if (prefix) Need("if");
                Expr();
                bool equal = Eat("eq") || Eat("==");
                if (!equal && !Eat("neq") && !Eat("!=")) throw Bad();
                Expr();
                bool brace = !prefix && Eat("{");
                if (prefix) Need("then");
                else if (!brace) Need("do");
                Need("return");
                var next = il.DefineLabel();
                il.Branch(equal ? ILOpCode.Bne_un : ILOpCode.Beq, next);
                il.LoadConstantI8(Integer()); il.OpCode(ILOpCode.Ret);
                Need(";"); Need(brace ? "}" : "fi");
                il.MarkLabel(next);
            }
            else
            {
                Cell(false); Need("="); Expr(); Need(";");
                il.OpCode(ILOpCode.Stelem_r8);
            }
        }
        il.LoadConstantI8(Integer()); il.OpCode(ILOpCode.Ret);
        Need(";"); Need("}"); Need("<eof>");
        // At most 32 nested operand groups, a pending guard or store and
        // the two temporaries used by an indexed cell.
        int offset = bodies.AddMethodBody(il, maxStack: 40, localVariablesSignature: sig);
        var method = new BlobBuilder();
        new BlobEncoder(method).MethodSignature().Parameters(probe ? 1 : 0,
            r => r.Type().Int64(), p => { if (probe) p.AddParameter().Type().Int64(); });
        var first = MetadataTokens.MethodDefinitionHandle(1);
        md.AddMethodDefinition(MethodAttributes.Public | MethodAttributes.Static, MethodImplAttributes.IL,
            md.GetOrAddString(probe ? "probe" : "main"), md.GetOrAddBlob(method), offset,
            MetadataTokens.ParameterHandle(1));
        if (probe) md.AddParameter(0, md.GetOrAddString("index"), 1);
        md.AddTypeDefinition(default, default, md.GetOrAddString("<Module>"), default,
            MetadataTokens.FieldDefinitionHandle(1), first);
        md.AddTypeDefinition(TypeAttributes.Public | TypeAttributes.Abstract | TypeAttributes.Sealed,
            md.GetOrAddString("AttoGenerated"), md.GetOrAddString("Functions"), obj,
            MetadataTokens.FieldDefinitionHandle(1), first);
        var pe = new ManagedPEBuilder(new PEHeaderBuilder(imageCharacteristics: Characteristics.ExecutableImage | Characteristics.Dll),
            new MetadataRootBuilder(md), stream, flags: CorFlags.ILOnly,
            deterministicIdProvider: static blobs => {
                using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                foreach (var blob in blobs) hash.AppendData(blob.GetBytes().AsSpan());
                return BlobContentId.FromHash(hash.GetHashAndReset());
            });
        var output = new BlobBuilder();
        pe.Serialize(output);
        return output;
    }
}
