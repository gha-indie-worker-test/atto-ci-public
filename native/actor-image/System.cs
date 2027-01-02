// The whole class library of a native actor image: only the types the C#
// compiler and .NET's native compiler insist on. Leaving out the real one is
// what keeps the .NET runtime, its heap and its threads out of the image.
// Generated actor code can use nothing but integers, pointers and constant text.
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace System
{
    public class Object { }
    public abstract class ValueType { }
    public abstract class Enum : ValueType { }
    public struct Void { }
    public struct Boolean { }
    public struct Char { }
    public struct SByte { }
    public struct Byte { }
    public struct Int16 { }
    public struct UInt16 { }
    public struct Int32 { }
    public struct UInt32 { public const uint MaxValue = 0xffffffff; }
    public struct Int64 { public const long MinValue = -9223372036854775808; }
    public struct UInt64 { }
    public struct IntPtr { }
    public struct UIntPtr { }
    public struct Single { }
    public struct Double { }
    public class String { public readonly int Length; }
    public abstract class Array { }
    public abstract class Delegate { }
    public abstract class MulticastDelegate : Delegate { }
    public class Attribute { }
    public class Type { }
    public class Exception { }
    public struct Nullable<T> where T : struct { }
    public struct RuntimeTypeHandle { }
    public struct RuntimeMethodHandle { }
    public struct RuntimeFieldHandle { }
    public enum AttributeTargets { All = 0x7fff }

    public sealed class AttributeUsageAttribute : Attribute
    {
        public AttributeUsageAttribute(AttributeTargets targets) { }
        public bool AllowMultiple { get; set; }
        public bool Inherited { get; set; }
    }

    public class ParamArrayAttribute : Attribute { }

    /// <summary>Only what a <c>"..."u8</c> constant and <c>fixed</c> need. The array constructors are never called.</summary>
    public readonly unsafe ref struct ReadOnlySpan<T>
    {
        private readonly void* _pointer;
        private readonly int _length;
        public ReadOnlySpan(void* pointer, int length) { _pointer = pointer; _length = length; }
        public ReadOnlySpan(T[] array) { _pointer = null; _length = 0; }
        public ReadOnlySpan(T[] array, int start, int length) { _pointer = null; _length = 0; }
        public int Length => _length;
        public byte* Pointer => (byte*)_pointer;
        public ref readonly T GetPinnableReference() => ref *(T*)_pointer;
    }
}

namespace System.Runtime.InteropServices
{
    public sealed class UnmanagedCallersOnlyAttribute : Attribute
    {
        public string EntryPoint;
        public Type[] CallConvs;
    }

    public sealed class InAttribute : Attribute { }

    public enum LayoutKind { Sequential = 0 }

    public sealed class StructLayoutAttribute : Attribute
    {
        public StructLayoutAttribute(LayoutKind kind) { }
    }
}

namespace System.Runtime.CompilerServices
{
    public class RuntimeHelpers { }
    public static class RuntimeFeature { public const string UnmanagedSignatureCallingConvention = "UnmanagedSignatureCallingConvention"; }
    public sealed class IsReadOnlyAttribute : Attribute { }
    public sealed class IsByRefLikeAttribute : Attribute { }
}

namespace Internal.Runtime.CompilerHelpers
{
    /// <summary>
    /// The native compiler calls these before a division it cannot prove safe.
    /// CheckedInt64 checks first, so they are never reached.
    /// </summary>
    internal static class ThrowHelpers
    {
        public static void ThrowDivideByZeroException() { while (true) { } }
        public static void ThrowOverflowException() { while (true) { } }
    }
}

namespace Atto.Generated
{
    /// <summary>
    /// Checked 64-bit arithmetic with the results of the program's
    /// StrictSigned64Arithmetic. An image cannot throw, so the first failure is
    /// kept and the program throws for it. After a failure the results mean
    /// nothing, and the caller must drop them.
    /// </summary>
    public struct CheckedInt64
    {
        // Mirrored by ActorImageV1.Check.
        public const int Overflow = 1, DivisionByZero = 2, NoSuchBlock = 3;

        public int Failure;

        private long Fail(int failure)
        {
            if (Failure == 0) Failure = failure;
            return 0;
        }

        public long Neg(long value) => value == long.MinValue ? Fail(Overflow) : -value;

        public long Add(long left, long right)
        {
            var sum = unchecked(left + right);
            return ((left ^ sum) & (right ^ sum)) < 0 ? Fail(Overflow) : sum;
        }

        public long Sub(long left, long right)
        {
            var difference = unchecked(left - right);
            return ((left ^ right) & (left ^ difference)) < 0 ? Fail(Overflow) : difference;
        }

        public long Mul(long left, long right)
        {
            // On magnitudes, 32 bits at a time: at most one high half may be nonzero.
            var negative = (left ^ right) < 0;
            ulong a = Magnitude(left), b = Magnitude(right);
            ulong aHigh = a >> 32, aLow = a & uint.MaxValue, bHigh = b >> 32, bLow = b & uint.MaxValue;
            if (aHigh != 0 && bHigh != 0) return Fail(Overflow);
            ulong high = aHigh * bLow + bHigh * aLow, low = aLow * bLow;
            if ((high >> 32) != 0) return Fail(Overflow);
            var product = unchecked(low + (high << 32));
            if (product < low || product > (negative ? 1UL << 63 : (1UL << 63) - 1)) return Fail(Overflow);
            return unchecked(negative ? -(long)product : (long)product);
        }

        public long DivTrunc(long dividend, long divisor)
        {
            if (divisor == 0) return Fail(DivisionByZero);
            if (divisor == -1) return Neg(dividend);
            return dividend / divisor;
        }

        public long Rem(long dividend, long divisor)
        {
            if (divisor == 0) return Fail(DivisionByZero);
            if (divisor == -1) return 0;
            return dividend % divisor;
        }

        public long Mod(long dividend, long divisor)
        {
            var remainder = Rem(dividend, divisor);
            if (remainder >= 0) return remainder;
            return divisor > 0 ? remainder + divisor : remainder - divisor;
        }

        private static ulong Magnitude(long value) => unchecked(value < 0 ? 0UL - (ulong)value : (ulong)value);
    }
}
