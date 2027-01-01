using Ores.Net.Compiler;

const string prefix = "fnc target(int a,int b):int{return a-b;}";
var cases = new (string Wrapper,string Actuals,int[] Projection)[]
{
    ("fnc wrap(int a,int b):int{return target(a,b);}", "44,2", new[]{0,1}),
    ("fnc wrap(int a,int b):int{return target(b,a);}", "2,44", new[]{1,0}),
    ("fnc wrap(int a,int b):int{return target(a,a);}", "44,2", new[]{0,0}),
    ("fnc wrap(int a,int b,int c):int{return target(c,a);}", "2,0,44", new[]{2,0}),
    ("fnc wrap(int a,int b):int{return target(a,a);}", "44,target(9223372036854775807,-1)", new[]{0,0})
};
foreach (var item in cases)
{
    string source = prefix + item.Wrapper + " pub fnc main():int{return wrap(" + item.Actuals + ");}";
    var original = OresStructuredCfgLowering.LowerModule(source);
    var (optimized,count) = OresStructuredCfgLowering.LowerProjectedWrapperModule(source);
    if (count != 1) throw new Exception("wrong rewrite count");
    var before = original.Main.Blocks[0].Instructions;
    var after = optimized.Main.Blocks[0].Instructions;
    if (before.Count != after.Count || before[^1].Target != "wrap" || after[^1].Target != "target" ||
        !after[^1].Arguments!.SequenceEqual(item.Projection.Select(i => before[^1].Arguments![i])))
        throw new Exception("wrong projected call");
    for (int i=0; i<before.Count-1; i++)
    {
        var a=before[i];var b=after[i];
        if ((a with { Arguments = null }) != (b with { Arguments = null }) ||
            !(a.Arguments ?? Array.Empty<int>()).SequenceEqual(b.Arguments ?? Array.Empty<int>()))
            throw new Exception("producer changed");
    }
    if (before[^1].ResultId != after[^1].ResultId || original.Helpers.Count != optimized.Helpers.Count)
        throw new Exception("definition inventory changed");
}
Console.WriteLine("NET_PROJECTED_WRAPPER_CFG_PASS cases=5");
