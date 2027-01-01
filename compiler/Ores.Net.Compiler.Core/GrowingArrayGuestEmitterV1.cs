using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
namespace Ores.Net.Compiler;

// Explicit closed source-to-C# emitter. Ordinary CFG and CIL modes unchanged.
// Each admitted operation emits straight-line code, not an evaluator.
public sealed class GrowingArrayGuestEmitterV1 {
    private static readonly Regex Token=new(@"\G(?:[A-Za-z][A-Za-z_0-9]*|[0-9]+|[-{}():;,.=<>])",RegexOptions.CultureInvariant);
    private static readonly HashSet<string> Names=new(StringComparer.Ordinal){"selector","index","slots","pair","v","chosen"};
    private static FormatException Deny()=>new("E_GROWING_ARRAY_PROFILE");
    private readonly List<string> tokens=new();
    private int at;
    private GrowingArrayGuestEmitterV1(string source){
        if(source is null||source.Length>65536)throw Deny();
        for(int i=0;i<source.Length;){
            if(source[i] is ' ' or '\t' or '\n' or '\r'){i++;continue;}
            Match m=Token.Match(source,i);
            if(!m.Success||m.Index!=i||tokens.Count>=1024)throw Deny();
            tokens.Add(PrimitiveSpelling.Resolve(m.Value,tokens.Count>0&&tokens[^1]=="."));i+=m.Length;
        }
    }
    private bool Eat(string s){if(at>=tokens.Count||tokens[at]!=s)return false;at++;return true;}
    private void Need(string s){if(!Eat(s))throw Deny();}
    private string Pop(){if(at>=tokens.Count)throw Deny();return tokens[at++];}
    private string Name(){string n=Pop();if(!Names.Contains(n))throw Deny();return n;}
    private long Number(){
        bool neg=Eat("-");string s=Pop();
        if(s.Length>19||s.Length==0)throw Deny();
        foreach(char c in s)if(c<'0'||c>'9')throw Deny();
        if(!long.TryParse((neg?"-":"")+s,NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long v))throw Deny();
        return v;
    }
    private static string Literal(long n)=>n==long.MinValue?"long.MinValue":n.ToString(CultureInfo.InvariantCulture)+"L";
    private string Lower(string cls){
        Need("fnc");string selector=Name();Need("(");Need(")");Need(":");Need("int");Need("{");Need("return");long selected=Number();Need(";");Need("}");
        Need("pub");Need("fnc");Need("main");Need("(");Need(")");Need(":");Need("void");Need("{");
        Need("let");Need("mut");Need("Array");Need("<");Need("int");Need(">");string root=Name();if(root==selector)throw Deny();
        Need("=");Need("new");Need("Array");Need("<");Need("int");Need(">");Need("(");Need(")");Need(";");
        Need("val");Need("int");string binding=Name();if(binding==root||binding==selector)throw Deny();
        Need("=");Need(selector);Need("(");Need(")");Need(";");
        var code=new StringBuilder("using System;\nusing Ores.Net.Runtime;\npublic static class "+cls+" {\n public readonly record struct Result(int Status,int Count);\n public static Result Run(MultiPoolReservationLedgerV1 ledger,long index,int budget,Span<long> output) {\n if(output.Length<32)throw new ArgumentException(\"output capacity\");\n int n=0;\n using var a=GrowingArrayBackingV1.TryOpen(ledger,budget);\n if(a is null)return new Result(12,n);\n");
        int ops=0;
        while(!Eat("return")){
            if(++ops>32)throw Deny();
            bool print=Eat("stdio");if(print){Need(".");Need("println");Need("(");}
            Need(root);Need(".");
            if(print&&Eat("size"))code.Append(" output[n++]=a.Size();\n");
            else if(!print&&Eat("add")){
                Need("(");long v=Number();Need(")");
                code.Append(" if(!a.Add("+Literal(v)+"))return new Result(12,n);\n");
            }else{
                Need(print?"get":"set");Need("(");string idx=Eat(binding)?"index":Literal(Number());
                code.Append(" if(!a.ValidIndex("+idx+"))return new Result(10,n);\n");
                if(print)code.Append(" output[n++]=a.Get("+idx+");\n");
                else{Need(",");code.Append(" a.Set("+idx+","+Literal(Number())+");\n");}
                Need(")");
            }
            if(print)Need(")");Need(";");
        }
        Need(";");Need("}");if(ops==0||at!=tokens.Count)throw Deny();
        return code.Append(" return new Result(0,n);\n }\n public static Result RunClosed(MultiPoolReservationLedgerV1 ledger,Span<long> output)=>Run(ledger,"+Literal(selected)+",248,output);\n}\n").ToString();
    }
    public static string Emit(string source,string className){
        if(className is null||!Regex.IsMatch(className,@"\AGuest[0-9]{1,3}\z",RegexOptions.CultureInvariant))throw Deny();
        return new GrowingArrayGuestEmitterV1(source).Lower(className);
    }
}
