namespace Atto.Interop.Fixture;
public static class ForeignMath
{
    public static long Combine(long left, long right) => checked(checked(left * 3L) + right);
}
