namespace Atto.Interop.Fixture;
public sealed class ForeignMath
{
    static ForeignMath() => System.Environment.SetEnvironmentVariable("ATTO_METADATA_FIXTURE_INITIALIZED", "yes");
    public static long Combine(long a, long b) => checked(checked(a * 3L) + b);
    public static int Combine(int a, int b) => -1;
    public long Instance(long a, long b) => checked(a + b);
}
