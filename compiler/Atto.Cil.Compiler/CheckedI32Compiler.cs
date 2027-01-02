using Range = Atto.Cil.Compiler.CheckedI32Interval.Bounds;
using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text;

namespace Atto.Cil.Compiler;

// Closed homogeneous signed i32 profile. Direct CIL, not C# or Reflection.Emit.
// All emitted slots are int32; analysis alone uses bounded widened int64.
internal sealed class CheckedI32Compiler
{
    private const long Min = int.MinValue, Max = int.MaxValue;
    private readonly record struct Scalar(int Slot, Range Range, string? Name = null, long? Literal = null);
    private sealed record Guard(int Slot, Dictionary<string,Range>? Yes, Dictionary<string,Range>? No);
    private readonly bool _static;
    private readonly bool _scale;
    private readonly List<string> _tokens = [];
    private readonly Dictionary<string,int> _slots = new(StringComparer.Ordinal);
    private Dictionary<string,Range>? _active = new(StringComparer.Ordinal);
    private readonly BlobBuilder _code = new();
    private readonly InstructionEncoder _il;
    private int _at, _slotCount;
    private static readonly Range Full = new(Min,Max);
    private static readonly HashSet<string> Reserved = new(StringComparer.Ordinal)
        { "pub","fnc","main","i32","int","const","return","do","if","then","else","fi","eq","neq" };
    private static CompilerError SourceError(string detail) => new("E_CHECKED_I32_SOURCE",detail);
    private static CompilerError Unproven() => new("E_CHECKED_I32_UNPROVEN","reachable arithmetic not proved in range");
    private CheckedI32Compiler(string source,bool requireStatic,bool scale)
    {
        _static=requireStatic;
        _scale=scale;
        if(scale&&!requireStatic)throw SourceError("scale requires static admission");
        _il=new InstructionEncoder(_code,new ControlFlowBuilder());
        Lex(source);
    }
    private static bool Alpha(char c) => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_';
    private static bool Digit(char c) => c is >= '0' and <= '9';
    private void Lex(string s)
    {
        if(s.Length>65536)throw SourceError("source budget");
        for(int i=0;i<s.Length;)
        {
            if(s[i] is ' ' or '\t' or '\r' or '\n'){i++;continue;}
            int start=i;
            if(Alpha(s[i])){i++;while(i<s.Length&&(Alpha(s[i])||Digit(s[i])))i++;}
            else if(Digit(s[i])){i++;while(i<s.Length&&Digit(s[i]))i++;}
            else if(i+1<s.Length&&s.Substring(i,2) is "<=" or ">=" or "&&" or "||")i+=2;
            else if("(){};:=+-*<>".Contains(s[i]))i++;
            else throw SourceError("unsupported token");
            if(_tokens.Count==512)throw SourceError("token budget");
            _tokens.Add(Ores.Net.Compiler.PrimitiveSpelling.Resolve(s[start..i],false));
        }
    }
    private string Peek()=>_at<_tokens.Count?_tokens[_at]:"";
    private bool Take(string x){if(Peek()!=x)return false;_at++;return true;}
    private void Need(string x){if(!Take(x))throw SourceError("expected "+x);}
    private string Name()
    {
        string n=Peek();if(n.Length==0||n.Length>64||!Alpha(n[0])||Reserved.Contains(n))throw SourceError("identifier");
        _at++;return n;
    }
    private int Slot(){if(_slotCount==512)throw SourceError("slot budget");return _slotCount++;}
    private Scalar Constant(long v)
    {
        int slot=Slot();_il.LoadConstantI4(checked((int)v));_il.StoreLocal(slot);
        return new(slot,new(v,v),Literal:v);
    }
    private long Magnitude()
    {
        string t=Peek();
        if(t.Length==0||!Digit(t[0]))throw SourceError("literal");
        long v=0;foreach(char c in t){if(!Digit(c)||v>(2147483648L-(c-'0'))/10)throw SourceError("literal range");v=v*10+c-'0';}
        _at++;return v;
    }
    private Range CheckedRange(long lo,long hi)
    {
        if(!_static||_active is null)return Full;
        if(lo<Min||hi>Max||lo>hi)throw Unproven();return new(lo,hi);
    }
    private Scalar Arithmetic(string op,Scalar a,Scalar b)
    {
        Range r=Full;
        if(_static&&_active is not null)
        {
            var x=a.Range;var y=b.Range;
            if(op=="+")r=CheckedRange(x.Lo+y.Lo,x.Hi+y.Hi);
            else if(op=="-")r=CheckedRange(x.Lo-y.Hi,x.Hi-y.Lo);
            else {long[] p=[x.Lo*y.Lo,x.Lo*y.Hi,x.Hi*y.Lo,x.Hi*y.Hi];r=CheckedRange(p.Min(),p.Max());}
        }
        int slot=Slot();
        if(_scale&&_static&&_active is not null&&op=="*")
        {
            // Original evaluation has already stored both operands. Only a
            // source literal and a local read qualify; no inferred singleton.
            Scalar leaf=a, factor=b;
            if(b.Name is not null&&a.Literal is not null){leaf=b;factor=a;}
            if(leaf.Name is not null&&factor.Literal is long m&&m>=2&&m<=Max
                &&(m&(m-1))==0&&leaf.Range.Lo>=Min/m&&leaf.Range.Hi<=Max/m)
            {
                int shift=0;for(long f=m;f>1;f/=2)shift++;
                // Signed widen before shifting; product fits i64 for i32 x
                // and shifts 1..30. Checked narrowing preserves overflow.
                _il.LoadLocal(leaf.Slot);
                _il.OpCode(ILOpCode.Conv_i8);
                _il.LoadConstantI4(shift);
                _il.OpCode(ILOpCode.Shl);
                _il.OpCode(ILOpCode.Conv_ovf_i4);
                _il.StoreLocal(slot);return new(slot,r);
            }
        }
        _il.LoadLocal(a.Slot);_il.LoadLocal(b.Slot);
        _il.OpCode(op=="+"?ILOpCode.Add_ovf:op=="-"?ILOpCode.Sub_ovf:ILOpCode.Mul_ovf);
        _il.StoreLocal(slot);return new(slot,r);
    }
    private Scalar Atom(int depth)
    {
        if(depth>32)throw SourceError("expression depth");
        if(Take("-"))return Peek().Length>0&&Digit(Peek()[0])?Constant(-Magnitude()):Arithmetic("-",Constant(0),Atom(depth+1));
        if(Take("(")){var a=Expr(depth+1);Need(")");return a;}
        if(Peek().Length>0&&Digit(Peek()[0])){long n=Magnitude();if(n>Max)throw SourceError("literal range");return Constant(n);}
        string name=Name();if(!_slots.TryGetValue(name,out int slot))throw SourceError("unbound name");
        return new(slot,_static&&_active is not null?_active[name]:Full,name);
    }
    private Scalar Product(int depth){var a=Atom(depth);while(Take("*"))a=Arithmetic("*",a,Atom(depth));return a;}
    private Scalar Expr(int depth=0){var a=Product(depth);while(Peek() is "+" or "-"){string op=Peek();_at++;a=Arithmetic(op,a,Product(depth));}return a;}
    private static string Inverse(string op)=>op switch {"<"=>">=","<="=>">",">"=>"<=",">="=>"<","eq"=>"neq","neq"=>"eq",_=>throw SourceError("comparison")};
    private static string Reverse(string op)=>op switch {"<"=>">","<="=>">=",">"=>"<",">="=>"<=",_=>op};
    private static bool Possible(string op,Range a,Range b)=>CheckedI32Interval.Possible(op,a,b);
    private static Dictionary<string,Range>? Restrict(Dictionary<string,Range> env,string name,string op,long k)
    {
        var bounds=CheckedI32Interval.Restrict(env[name],op,k);
        if(bounds is null)return null;
        var copy=new Dictionary<string,Range>(env,StringComparer.Ordinal);copy[name]=bounds.Value;return copy;
    }
    private Dictionary<string,Range>? Refine(string op,Scalar a,Scalar b)
    {
        if(!_static||_active is null)return _active;
        if(!Possible(op,a.Range,b.Range))return null;
        if(a.Name is string n&&b.Range.Lo==b.Range.Hi)return Restrict(_active,n,op,b.Range.Lo);
        if(b.Name is string m&&a.Range.Lo==a.Range.Hi)return Restrict(_active,m,Reverse(op),a.Range.Lo);
        return _active;
    }
    private static Dictionary<string,Range>? Join(Dictionary<string,Range>? a,Dictionary<string,Range>? b)
    {
        if(a is null)return b;if(b is null)return a;
        var r=new Dictionary<string,Range>(a,StringComparer.Ordinal);
        foreach(var (name,x) in a){var y=b[name];r[name]=CheckedI32Interval.Hull(x,y);}return r;
    }
    private Guard Comparison()
    {
        var a=Expr();string op=Peek();if(op is not ("<" or "<=" or ">" or ">=" or "eq" or "neq"))throw SourceError("comparison");
        _at++;var b=Expr();int slot=Slot();_il.LoadLocal(a.Slot);_il.LoadLocal(b.Slot);
        _il.OpCode(op is "<" or ">="?ILOpCode.Clt:op is ">" or "<="?ILOpCode.Cgt:ILOpCode.Ceq);
        if(op is ">=" or "<=" or "neq"){_il.LoadConstantI4(0);_il.OpCode(ILOpCode.Ceq);}
        _il.StoreLocal(slot);return new(slot,Refine(op,a,b),Refine(Inverse(op),a,b));
    }
    private Guard Lazy(Guard left,bool and,Func<Guard> next)
    {
        int slot=Slot();var done=_il.DefineLabel();
        _il.LoadLocal(left.Slot);_il.StoreLocal(slot);_il.LoadLocal(left.Slot);
        _il.Branch(and?ILOpCode.Brfalse:ILOpCode.Brtrue,done);
        _active=and?left.Yes:left.No;var r=next();_il.LoadLocal(r.Slot);_il.StoreLocal(slot);_il.MarkLabel(done);
        return and?new(slot,r.Yes,Join(left.No,r.No)):new(slot,Join(left.Yes,r.Yes),r.No);
    }
    private Guard And(){var a=Comparison();while(Take("&&"))a=Lazy(a,true,Comparison);return a;}
    private Guard Condition(){var a=And();while(Take("||"))a=Lazy(a,false,And);return a;}
    private void Terminal(){Need("return");var a=Expr();Need(";");_il.LoadLocal(a.Slot);_il.OpCode(ILOpCode.Ret);}
    private void CompileBody()
    {
        Need("pub");Need("fnc");Need("main");Need("(");Need("i32");string parameter=Name();Need(")");Need(":");Need("i32");Need("{");
        int input=Slot();_il.LoadArgument(0);_il.StoreLocal(input);_slots.Add(parameter,input);_active!.Add(parameter,Full);
        while(Take("const"))
        {
            Need("i32");string n=Name();if(_slots.ContainsKey(n))throw SourceError("duplicate binding");
            Need("=");var a=Expr();Need(";");_slots.Add(n,a.Slot);_active!.Add(n,a.Range);
        }
        if(Take("do"))
        {
            Need("if");var g=Condition();Need("then");var no=_il.DefineLabel();
            _il.LoadLocal(g.Slot);_il.Branch(ILOpCode.Brfalse,no);_active=g.Yes;Terminal();
            _il.MarkLabel(no);_active=g.No;
            if(Take("else")){Terminal();Need("fi");}else {Need("fi");Terminal();}
        }else Terminal();
        Need("}");if(_at!=_tokens.Count)throw SourceError("trailing source");
    }
    private byte[] Emit(string source)
    {
        CompileBody();
        var metadata=new MetadataBuilder();var stream=new BlobBuilder();var bodies=new MethodBodyStreamEncoder(stream);
        var mvid=new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(_scale?"checked-i32-scale-v1\0"+source:source)).AsSpan(0,16));
        metadata.AddModule(0,metadata.GetOrAddString("AttoI32Guest.dll"),metadata.GetOrAddGuid(mvid),default,default);
        metadata.AddAssembly(metadata.GetOrAddString("AttoI32Guest"),new Version(1,0,0,0),default,default,0,AssemblyHashAlgorithm.None);
        var runtime=metadata.AddAssemblyReference(metadata.GetOrAddString("System.Runtime"),new Version(8,0,0,0),default,
            metadata.GetOrAddBlob(new byte[]{0xb0,0x3f,0x5f,0x7f,0x11,0xd5,0x0a,0x3a}),default,default);
        var obj=metadata.AddTypeReference(runtime,metadata.GetOrAddString("System"),metadata.GetOrAddString("Object"));
        var localSig=new BlobBuilder();var localEncoder=new BlobEncoder(localSig).LocalVariableSignature(_slotCount);
        for(int i=0;i<_slotCount;i++)localEncoder.AddVariable().Type().Int32();
        var locals=metadata.AddStandaloneSignature(metadata.GetOrAddBlob(localSig));
        int body=bodies.AddMethodBody(_il,maxStack:2,localVariablesSignature:locals);
        var sig=new BlobBuilder();new BlobEncoder(sig).MethodSignature().Parameters(1,r=>r.Type().Int32(),p=>p.AddParameter().Type().Int32());
        metadata.AddMethodDefinition(MethodAttributes.Public|MethodAttributes.Static|MethodAttributes.HideBySig,
            MethodImplAttributes.IL,metadata.GetOrAddString("main"),metadata.GetOrAddBlob(sig),body,MetadataTokens.ParameterHandle(1));
        metadata.AddParameter(ParameterAttributes.None,metadata.GetOrAddString("x"),1);
        metadata.AddTypeDefinition(default,default,metadata.GetOrAddString("<Module>"),default,MetadataTokens.FieldDefinitionHandle(1),MetadataTokens.MethodDefinitionHandle(1));
        metadata.AddTypeDefinition(TypeAttributes.Public|TypeAttributes.Class|TypeAttributes.Abstract|TypeAttributes.Sealed|TypeAttributes.BeforeFieldInit,
            metadata.GetOrAddString("AttoGenerated"),metadata.GetOrAddString("Functions"),obj,MetadataTokens.FieldDefinitionHandle(1),MetadataTokens.MethodDefinitionHandle(1));
        var pe=new ManagedPEBuilder(new PEHeaderBuilder(imageCharacteristics:Characteristics.ExecutableImage|Characteristics.Dll),
            new MetadataRootBuilder(metadata),stream,flags:CorFlags.ILOnly,deterministicIdProvider:static blobs=>{
                using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                foreach(var blob in blobs)hash.AppendData(blob.GetBytes().AsSpan());
                return BlobContentId.FromHash(hash.GetHashAndReset());});
        var output=new BlobBuilder();pe.Serialize(output);return output.ToArray();
    }
    internal static int Run(string[] args)
    {
        if(args.Length!=3||!args[1].EndsWith(".atto",StringComparison.Ordinal)||!args[2].EndsWith(".dll",StringComparison.Ordinal))
        {Console.Error.WriteLine("E_CHECKED_I32_SOURCE: expected source.atto output.dll");return 64;}
        try
        {
            byte[] buffer=new byte[65537];int length=0;
            using(var stream=File.OpenRead(args[1])){int got;while(length<buffer.Length&&(got=stream.Read(buffer,length,buffer.Length-length))>0)length+=got;}
            if(length>65536)throw SourceError("source budget");
            string source=new UTF8Encoding(false,true).GetString(buffer,0,length);
            bool scale=args[0]=="--static-checked-i32-scale-cil-v1";
            byte[] output=new CheckedI32Compiler(source,scale||args[0]=="--static-checked-i32-cil-v1",scale).Emit(source);
            string final=Path.GetFullPath(args[2]),temp=final+"."+Guid.NewGuid().ToString("N")+".tmp";
            bool own=false;try{using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){own=true;f.Write(output);}File.Move(temp,final,false);own=false;}
            finally{if(own)File.Delete(temp);}
            Console.WriteLine("ATTO_CHECKED_I32_CIL_PASS");return 0;
        }
        catch(CompilerError e){Console.Error.WriteLine(e.Code+": "+e.Message);return 2;}
        catch(Exception e)when(e is IOException or UnauthorizedAccessException or DecoderFallbackException){Console.Error.WriteLine("E_IO: "+e.Message);return 3;}
    }
}
