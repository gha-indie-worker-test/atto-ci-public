using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text;

namespace Atto.Cil.Compiler;

// Explicit hosted bounded scalar profile; no general collection ABI.
internal sealed class SequenceCompiler
{
    private sealed record Index(bool Dynamic,long Value);
    private enum Sort { None, Asc, Desc }
    private sealed record Operation(Index Index,bool Write,long Value,Sort Ordering=Sort.None);
    private readonly IReadOnlyList<string> tokens;
    private readonly List<long> cells=[];
    private readonly List<Operation> ops=[];
    private int pos;
    private long selected;
    private bool booleanCells;
    private long Cell(){if(!booleanCells)return Num();if(Eat("false"))return 0;if(Eat("true"))return 1;throw Bad();}
    private string Peek => tokens[pos];
    private static CompilerError Bad()=>new("E_SEQUENCE_PROFILE","unsupported bounded scalar sequence source");
    private SequenceCompiler(string source){tokens=new Parser(source,countedReady:true).CountedTokens;Parse();}
    private bool Eat(string s){if(Peek!=s)return false;pos++;return true;}
    private void Need(string s){if(!Eat(s))throw Bad();}
    private string Name(){var n=Peek;if(n is not ("selector" or "index" or "slots" or "pair"))throw Bad();pos++;return n;}
    private long Num(){
        bool neg=Eat("-");var n=Peek;
        if(n.Length is <1 or >19 || !n.All(char.IsAsciiDigit)||
          !long.TryParse((neg?"-":"")+n,NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out var v))throw Bad();
        pos++;return v;
    }
    private Index ReadIndex(string binding){Need("[");var i=Eat(binding)?new Index(true,0):new Index(false,Num());Need("]");return i;}
    private void Parse(){
        Need("fnc");var selector=Name();Need("(");Need(")");Need(":");Need("int");Need("{");Need("return");selected=Num();Need(";");Need("}");
        Need("pub");Need("fnc");Need("main");Need("(");Need(")");Need(":");Need("void");Need("{");
        bool array=Eat("val");if(array){Need("Array");Need("<");booleanCells=Eat("bool");if(!booleanCells)Need("int");Need(">");}else Need("const");
        var root=Name();if(root==selector)throw Bad();Need("=");
        if(array)Need("[");else{Need("tuple");Need("(");}
        do{if(cells.Count==16)throw Bad();cells.Add(Cell());}while(!Eat(array?"]":")")&&Eat(","));
        if(tokens[pos-1]!=(array?"]":")"))throw Bad();
        Need(";");Need("val");Need("int");var binding=Name();if(binding==root||binding==selector)throw Bad();
        Need("=");Need(selector);Need("(");Need(")");Need(";");
        while(!Eat("return")){
            if(ops.Count==32)throw Bad();
            if(Eat("stdio")){Need(".");Need("println");Need("(");Need(root);var i=ReadIndex(binding);Need(")");Need(";");ops.Add(new(i,false,0));}
            else if(array&&Eat(booleanCells?"Boolean":"Integer")){Need(".");Need("sort");Need("(");Need(root);Need(")");Need(";");ops.Add(new(new(false,0),false,0,Sort.Asc));}
            else if(array&&Eat(root)){
                if(Eat(".")){
                    var ordering=Eat("sort")?Sort.Asc:Eat("sort_desc")?Sort.Desc:Sort.None;
                    if(ordering==Sort.None)throw Bad();
                    Need("(");Need(")");Need(";");ops.Add(new(new(false,0),false,0,ordering));
                }else{var i=ReadIndex(binding);Need("=");var v=Cell();Need(";");ops.Add(new(i,true,v));}
            }
            else throw Bad();
        }
        Need(";");Need("}");if(Peek!="<eof>"||ops.Count==0)throw Bad();
    }
    private void Emit(string source,string destination,bool heap32){
        // Separate storage profile remains unsupported until its own qualification.
        if(heap32&&(booleanCells||ops.Any(op=>op.Ordering!=Sort.None)))throw Bad();
        var md=new MetadataBuilder();var stream=new BlobBuilder();var bodies=new MethodBodyStreamEncoder(stream);
        md.AddModule(0,md.GetOrAddString("AttoGuest.dll"),md.GetOrAddGuid(new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(source)).AsSpan(0,16))),default,default);
        md.AddAssembly(md.GetOrAddString("AttoGuest"),new Version(1,0,0,0),default,default,0,AssemblyHashAlgorithm.None);
        AssemblyReferenceHandle Ref(string n)=>md.AddAssemblyReference(md.GetOrAddString(n),new Version(8,0,0,0),default,
            md.GetOrAddBlob(new byte[]{0xb0,0x3f,0x5f,0x7f,0x11,0xd5,0x0a,0x3a}),default,default);
        var obj=md.AddTypeReference(Ref("System.Runtime"),md.GetOrAddString("System"),md.GetOrAddString("Object"));
        var console=md.AddTypeReference(Ref("System.Console"),md.GetOrAddString("System"),md.GetOrAddString("Console"));
        var printSig=new BlobBuilder();new BlobEncoder(printSig).MethodSignature().Parameters(1,r=>r.Void(),p=>{var t=p.AddParameter().Type();if(booleanCells)t.String();else t.Int64();});
        var print=md.AddMemberReference(console,md.GetOrAddString("WriteLine"),md.GetOrAddBlob(printSig));
        MemberReferenceHandle acquire=default,release=default,read=default,write=default;
        if(heap32){
            var host=md.AddAssemblyReference(md.GetOrAddString("AttoSequenceHeap32Host"),new Version(1,0,0,0),default,default,default,default);
            var storage=md.AddTypeReference(host,md.GetOrAddString("AttoSequenceHeap32Host"),md.GetOrAddString("Storage"));
            var a=new BlobBuilder();new BlobEncoder(a).MethodSignature().Parameters(1,r=>r.Type().Boolean(),p=>p.AddParameter().Type().Int32());
            acquire=md.AddMemberReference(storage,md.GetOrAddString("Acquire"),md.GetOrAddBlob(a));
            var f=new BlobBuilder();new BlobEncoder(f).MethodSignature().Parameters(0,r=>r.Void(),p=>{});
            release=md.AddMemberReference(storage,md.GetOrAddString("Release"),md.GetOrAddBlob(f));
            var rd=new BlobBuilder();new BlobEncoder(rd).MethodSignature().Parameters(1,r=>r.Type().Int64(),p=>p.AddParameter().Type().Int32());
            read=md.AddMemberReference(storage,md.GetOrAddString("Read"),md.GetOrAddBlob(rd));
            var wr=new BlobBuilder();new BlobEncoder(wr).MethodSignature().Parameters(2,r=>r.Void(),p=>{p.AddParameter().Type().Int32();p.AddParameter().Type().Int64();});
            write=md.AddMemberReference(storage,md.GetOrAddString("Write"),md.GetOrAddBlob(wr));
        }
        var ls=new BlobBuilder();int localCount=heap32?1:cells.Count+(booleanCells?2:1);
        var locals=new BlobEncoder(ls).LocalVariableSignature(localCount);
        for(int i=0;i<localCount;i++){var t=locals.AddVariable().Type();if(booleanCells&&i<cells.Count+1)t.Boolean();else t.Int64();}
        var localSig=md.AddStandaloneSignature(md.GetOrAddBlob(ls));
        var code=new BlobBuilder();var il=new InstructionEncoder(code,new ControlFlowBuilder());
        var denied=il.DefineLabel();int scratch=heap32?0:cells.Count+(booleanCells?1:0);
        int swapScratch=booleanCells?cells.Count:scratch;
        void LoadCell(long v){if(booleanCells)il.LoadConstantI4((int)v);else il.LoadConstantI8(v);}
        if(heap32){
            var admitted=il.DefineLabel();
            il.LoadConstantI4(cells.Count*8);il.Call(acquire);il.Branch(ILOpCode.Brtrue,admitted);
            il.LoadConstantI4(12);il.OpCode(ILOpCode.Ret);il.MarkLabel(admitted);
        }
        for(int i=0;i<cells.Count;i++){
            if(heap32)il.LoadConstantI4(i);
            LoadCell(cells[i]);
            if(heap32)il.Call(write);else il.StoreLocal(i);
        }
        foreach(var op in ops){
            if(op.Ordering!=Sort.None){
                // Strict signed adjacent compare-exchanges. Both operands are
                // loaded before the signed branch; scratch is the existing local.
                for(int pass=1;pass<cells.Count;pass++){
                    for(int j=0;j<cells.Count-pass;j++){
                        var keep=il.DefineLabel();
                        il.LoadLocal(j);il.LoadLocal(j+1);
                        il.Branch(op.Ordering==Sort.Asc?ILOpCode.Ble:ILOpCode.Bge,keep);
                        il.LoadLocal(j);il.StoreLocal(swapScratch);
                        il.LoadLocal(j+1);il.StoreLocal(j);
                        il.LoadLocal(swapScratch);il.StoreLocal(j+1);
                        il.MarkLabel(keep);
                    }
                }
                continue;
            }
            if(op.Index.Dynamic)il.LoadArgument(0);else il.LoadConstantI8(op.Index.Value);
            il.StoreLocal(scratch);
            il.LoadLocal(scratch);il.LoadConstantI8(0);il.Branch(ILOpCode.Blt,denied);
            il.LoadLocal(scratch);il.LoadConstantI8(cells.Count);il.Branch(ILOpCode.Bge,denied);
            var done=il.DefineLabel();
            for(int i=0;i<cells.Count;i++){
                var next=il.DefineLabel();
                il.LoadLocal(scratch);il.LoadConstantI8(i);il.Branch(ILOpCode.Bne_un,next);
                if(op.Write){
                    if(heap32)il.LoadConstantI4(i);
                    LoadCell(op.Value);
                    if(heap32)il.Call(write);else il.StoreLocal(i);
                }else{
                    if(heap32){il.LoadConstantI4(i);il.Call(read);}else il.LoadLocal(i);
                    if(booleanCells){
                        var falseLabel=il.DefineLabel();var textReady=il.DefineLabel();
                        il.Branch(ILOpCode.Brfalse,falseLabel);
                        il.LoadString(md.GetOrAddUserString("true"));il.Branch(ILOpCode.Br,textReady);
                        il.MarkLabel(falseLabel);il.LoadString(md.GetOrAddUserString("false"));il.MarkLabel(textReady);
                    }
                    il.Call(print);
                }
                il.Branch(ILOpCode.Br,done);il.MarkLabel(next);
            }
            il.Branch(ILOpCode.Br,denied);il.MarkLabel(done);
        }
        if(heap32)il.Call(release);
        il.LoadConstantI4(0);il.OpCode(ILOpCode.Ret);
        il.MarkLabel(denied);if(heap32)il.Call(release);
        il.LoadConstantI4(10);il.OpCode(ILOpCode.Ret);
        int runOffset=bodies.AddMethodBody(il,maxStack:2,localVariablesSignature:localSig);
        var entryCode=new BlobBuilder();var entry=new InstructionEncoder(entryCode,new ControlFlowBuilder());
        entry.LoadConstantI8(selected);entry.Call(MetadataTokens.MethodDefinitionHandle(1));entry.OpCode(ILOpCode.Ret);
        int mainOffset=bodies.AddMethodBody(entry,maxStack:1);
        void Method(string name,int count,int offset,int param){
            var sig=new BlobBuilder();new BlobEncoder(sig).MethodSignature().Parameters(count,r=>r.Type().Int32(),
                p=>{if(count==1)p.AddParameter().Type().Int64();});
            md.AddMethodDefinition(MethodAttributes.Public|MethodAttributes.Static|MethodAttributes.HideBySig,MethodImplAttributes.IL,
                md.GetOrAddString(name),md.GetOrAddBlob(sig),offset,MetadataTokens.ParameterHandle(param));
        }
        Method("SequenceRun",1,runOffset,1);md.AddParameter(ParameterAttributes.None,md.GetOrAddString("index"),1);
        Method("SequenceClosedMain",0,mainOffset,2);
        md.AddTypeDefinition(default,default,md.GetOrAddString("<Module>"),default,MetadataTokens.FieldDefinitionHandle(1),MetadataTokens.MethodDefinitionHandle(1));
        md.AddTypeDefinition(TypeAttributes.Public|TypeAttributes.Class|TypeAttributes.Abstract|TypeAttributes.Sealed|TypeAttributes.BeforeFieldInit,
            md.GetOrAddString("AttoGenerated"),md.GetOrAddString("Functions"),obj,MetadataTokens.FieldDefinitionHandle(1),MetadataTokens.MethodDefinitionHandle(1));
        var pe=new ManagedPEBuilder(new PEHeaderBuilder(imageCharacteristics:Characteristics.ExecutableImage|Characteristics.Dll),
            new MetadataRootBuilder(md),stream,flags:CorFlags.ILOnly,deterministicIdProvider:static blobs=>{
              using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
              foreach(var b in blobs)hash.AppendData(b.GetBytes().AsSpan());
              return BlobContentId.FromHash(hash.GetHashAndReset());
            });
        var output=new BlobBuilder();pe.Serialize(output);
        var path=Path.GetFullPath(destination);var tmp=path+".tmp";bool own=false;
        try{using(var file=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){own=true;output.WriteContentTo(file);file.Flush(true);}
            File.Move(tmp,path,false);own=false;}
        finally{if(own)File.Delete(tmp);}
    }
    internal static int Run(string[] args){
        try{
            if(args.Length!=4||args[3]!="--allow-stdio"||!args[1].EndsWith(".atto",StringComparison.Ordinal)||!args[2].EndsWith(".dll",StringComparison.Ordinal))
                throw new CompilerError("E_PERMISSION","expected --sequence-cil-v1 input.atto output.dll --allow-stdio");
            if(new FileInfo(args[1]).Length>65536)throw Bad();
            var source=File.ReadAllText(args[1],new UTF8Encoding(false,true));
            new SequenceCompiler(source).Emit(source,args[2],args[0]=="--sequence-heap32-cil-v1");return 0;
        }catch(CompilerError e){Console.Error.WriteLine(e.Code+": "+e.Message);return 2;}
        catch(Exception e)when(e is IOException or UnauthorizedAccessException or DecoderFallbackException){Console.Error.WriteLine("E_IO: "+e.Message);return 3;}
    }
}
