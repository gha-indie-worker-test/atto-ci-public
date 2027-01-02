// Generated from checked Atto nominal ownership and types.
#nullable enable
using System;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
namespace Oreslang.Generated;
internal static class GuestShift
{
    internal static int Count(long value) => value is >= 0 and <= 63
        ? (int)value : throw new ArgumentOutOfRangeException(nameof(value));
}

internal sealed partial class GuestArray<T>
{
    private readonly List<T> items = new();
    internal long Size => items.Count;
    internal T Get(long index) => items[checked((int)index)];
    internal GuestOption<T> GetCopy(long index) => index >= 0 && index < items.Count
        ? GuestOption<T>.Some(items[(int)index]) : GuestOption<T>.None();
    internal void Add(T value) => items.Add(value);
    internal void Set(long index, T value) => items[checked((int)index)] = value;
    internal GuestOption<T> Pop()
    {
        if (items.Count == 0) return GuestOption<T>.None();
        int last = items.Count - 1;
        T value = items[last];
        items.RemoveAt(last);
        return GuestOption<T>.Some(value);
    }
    internal IEnumerable<T> Entries => items;
    internal static GuestArray<T> Of(params T[] values)
    {
        var result = new GuestArray<T>();
        foreach (T value in values) result.Add(value);
        return result;
    }
}

internal sealed partial class GuestOption<T>
{
    private bool present;
    private T value;
    private GuestOption(bool present, T value)
    {
        this.present = present;
        this.value = value;
    }
    internal static GuestOption<T> Some(T value) => new(true, value);
    internal static GuestOption<T> None() => new(false, default!);
    internal bool IsNone() => !present;
    internal bool IsSome() => present;
    internal bool SomeIs(T other) => present && System.Collections.Generic.EqualityComparer<T>.Default.Equals(value, other);
    /// <summary>The value, left in place; only copyable values are read this way.</summary>
    internal GuestOption<T> Copy() => new(present, value);
    internal T Peek() => present ? value : throw new InvalidOperationException("None");
    internal T UnwrapOr(T fallback) => present ? value : fallback;
    internal T Unwrap()
    {
        if (!present) throw new InvalidOperationException("None");
        T result = value;
        value = default!;
        present = false;
        return result;
    }
}

internal readonly struct GuestUnit { }

internal sealed partial class GuestResult<T, E>
{
    private int tag;
    private T value;
    private E error;
    private GuestResult(int tag, T value, E error)
    {
        this.tag = tag;
        this.value = value;
        this.error = error;
    }
    internal static GuestResult<T, E> Ok(T value) => new(1, value, default!);
    internal static GuestResult<T, E> Err(E error) => new(2, default!, error);
    internal bool IsErr() => tag == 2;
    internal bool IsOk() => tag == 1;
    internal bool OkIs(T other) => tag == 1 && System.Collections.Generic.EqualityComparer<T>.Default.Equals(value, other);
    internal bool ErrIs(Func<E, bool> test) => tag == 2 && test(error);
    internal GuestResult<T, E> Copy() => new(tag, value, error);
    internal T Peek() => tag == 1 ? value : throw new InvalidOperationException("Err or consumed Result");
    internal E PeekErr() => tag == 2 ? error : throw new InvalidOperationException("Ok or consumed Result");
    internal T Unwrap()
    {
        if (tag != 1) throw new InvalidOperationException("Err or consumed Result");
        T result = value;
        value = default!;
        tag = 0;
        return result;
    }
    internal E UnwrapErr()
    {
        if (tag != 2) throw new InvalidOperationException("Ok or consumed Result");
        E result = error;
        error = default!;
        tag = 0;
        return result;
    }
}

internal static class GuestText
{
    internal static GuestArray<long> Codepoints(string value)
    {
        var result = new GuestArray<long>();
        ReadOnlySpan<char> remaining = value.AsSpan();
        while (!remaining.IsEmpty)
        {
            if (Rune.DecodeFromUtf16(remaining, out Rune scalar, out int used) != System.Buffers.OperationStatus.Done)
                throw new ArgumentException("String contains an invalid Unicode scalar");
            result.Add(scalar.Value);
            remaining = remaining[used..];
        }
        return result;
    }
    internal static long Length(string value)
    {
        long count = 0;
        foreach (var scalar in value.EnumerateRunes()) count++;
        return count;
    }
    internal static long MonotonicNs() =>
        checked((long)((Int128)System.Diagnostics.Stopwatch.GetTimestamp() * 1_000_000_000 /
            System.Diagnostics.Stopwatch.Frequency));
    internal static void Print(bool value) => Console.WriteLine(value ? "true" : "false");
    internal static void Print(long value) => Console.WriteLine(value.ToString(System.Globalization.CultureInfo.InvariantCulture));
    internal static void Print(string value) => Console.WriteLine(value);
    internal static void PrintPart(string value) => Console.Write(value);
    internal static GuestArray<string> SplitLiteral(string value, string separator) => separator.Length == 0
        ? throw new ArgumentException("split_literal delimiter cannot be empty")
        : GuestArray<string>.Of(value.Split(separator, StringSplitOptions.None));
    internal static string Format(long value) => value.ToString(System.Globalization.CultureInfo.InvariantCulture);
    internal static string Format(bool value) => value ? "true" : "false";
}

internal sealed class SharedIdentity<T> where T : class
{
    private readonly T payload;
    internal SharedIdentity(T payload) => this.payload = payload;
}
internal static class OwnedMove
{
    internal static T Replace<T>(ref T source, T next) { T value = source; source = next; return value; }
    internal static T Take<T>(ref T source) where T : class
    {
        T value = source;
        source = null!;
        return value;
    }
}
internal sealed class Class_u0_Chunk
{
    internal readonly long Field_size;
    internal Class_u0_Chunk(long Local_n_0)
    {
        this.Field_size = Local_n_0;
    }
}
internal interface Class_u0_Sized_of_int
{
    GuestOption<long> Call_first();
    long Call_count();
}
internal static partial class NominalProgram
{
    public static long Run() => Call_u0_main();
    internal static long Call_u0_measure(Class_u0_Chunk Local_c_0)
    {
        return Local_c_0.Field_size;
    }
    internal static long Call_u0_inc(long Local_x_0)
    {
        return checked(Local_x_0 + 1L);
    }
    internal static long Call_u0_first_of(Class_u0_Sized_of_int Local_s_0)
    {
        return Local_s_0.Call_first().UnwrapOr(-1L);
    }
    internal static long Call_u0_main()
    {
        Class_u0_Bag_of_u0_5f_Chunk Local_owned_0 = new Class_u0_Bag_of_u0_5f_Chunk();
        Local_owned_0.Call_add(new Class_u0_Chunk(5L));
        Local_owned_0.Call_add(new Class_u0_Chunk(6L));
        GuestArray<Class_u0_Chunk> Local_taken_1 = Local_owned_0.Call_drain();
        if ((((Local_owned_0.Call_count() != 0L) || (Local_taken_1.Size != 2L)) || (Local_taken_1.Get(1L).Field_size != 6L)))
        {
            return 2L;
        }
        GuestOption<Class_u0_Chunk> Local_none_2 = Local_owned_0.Call_swap(new Class_u0_Chunk(8L));
        if (Local_none_2.IsSome())
        {
            return 3L;
        }
        var __result_match_3 = Local_owned_0.Call_swap(new Class_u0_Chunk(9L));
        if (__result_match_3.IsSome())
        {
            Class_u0_Chunk Local_c_4 = __result_match_3.Unwrap();
            if ((Local_c_4.Field_size != 8L))
            {
                return 4L;
            }
        }
        else if (__result_match_3.IsNone())
        {
            return 5L;
        }
        else throw new InvalidOperationException("Consumed value");
        Class_u0_Row_of_int Local_ints_5 = new Class_u0_Row_of_int();
        if ((NominalProgram.Call_u0_first_of(Local_ints_5) != -1L))
        {
            return 6L;
        }
        Local_ints_5.Call_add(7L);
        Local_ints_5.Call_add(20L);
        if ((NominalProgram.Call_u0_first_of(Local_ints_5) != 7L))
        {
            return 7L;
        }
        GuestArray<long> Local_numbers_6 = Local_ints_5.Call_drain();
        long Local_by_7 = 2L;
        if ((NominalProgram.Call_u0_fold_of_int_int(Local_numbers_6, 1L, ((Func<long, long, long>)((long Local_sum_8, long Local_n_9) => checked(Local_sum_8 + checked(Local_n_9 * Local_by_7))))) != 55L))
        {
            return 8L;
        }
        Func<long, bool> Local_f_11 = NominalProgram.Call_u0_compose_of_int_int_bool(((Func<long, bool>)((long Local_x_10) => (Local_x_10 > 10L))), NominalProgram.Call_u0_compose_of_int_int_int(new Func<long, long>(NominalProgram.Call_u0_inc), new Func<long, long>(NominalProgram.Call_u0_inc)));
        if ((!(Local_f_11(9L)) || Local_f_11(8L)))
        {
            return 9L;
        }
        Func<Class_u0_Chunk, long> Local_size_of_12 = new Func<Class_u0_Chunk, long>(NominalProgram.Call_u0_measure);
        if ((checked(Local_size_of_12(Local_taken_1.Get(0L)) + Local_size_of_12(new Class_u0_Chunk(1L))) != 6L))
        {
            return 10L;
        }
        GuestArray<Func<long, long>> Local_steps_14 = GuestArray<Func<long, long>>.Of(new Func<long, long>(NominalProgram.Call_u0_inc), ((Func<long, long>)((long Local_x_13) => checked(Local_x_13 * 10L))));
        long Local_v_15 = 1L;
        for (long Local_i_16 = 0L; (Local_i_16 < Local_steps_14.Size); Local_i_16 = checked(Local_i_16 + 1L))
        {
            Func<long, long> Local_step_17 = Local_steps_14.Get(Local_i_16);
            Local_v_15 = Local_step_17(Local_v_15);
        }
        if ((Local_v_15 != 20L))
        {
            return 11L;
        }
        return 42L;
    }
}
internal sealed partial class Class_u0_Bag_of_u0_5f_Chunk
{
    internal GuestArray<Class_u0_Chunk> Field_items = new GuestArray<Class_u0_Chunk>();
    internal GuestOption<Class_u0_Chunk> Field_last = GuestOption<Class_u0_Chunk>.None();
    internal Class_u0_Bag_of_u0_5f_Chunk()
    {
    }
}
internal sealed partial class Class_u0_Row_of_int : Class_u0_Sized_of_int
{
    internal GuestArray<long> Field_items = new GuestArray<long>();
    internal Class_u0_Row_of_int()
    {
    }
}
internal sealed partial class Class_u0_Bag_of_u0_5f_Chunk
{
    internal void Call_add(Class_u0_Chunk Local_item_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        this.Field_items.Add(OwnedMove.Take(ref Local_item_0));
    }
}
internal sealed partial class Class_u0_Bag_of_u0_5f_Chunk
{
    internal GuestArray<Class_u0_Chunk> Call_drain()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        GuestArray<Class_u0_Chunk> Local_old_0 = OwnedMove.Replace(ref this.Field_items, new GuestArray<Class_u0_Chunk>());
        this.Field_items = new GuestArray<Class_u0_Chunk>();
        return OwnedMove.Take(ref Local_old_0);
    }
}
internal sealed partial class Class_u0_Bag_of_u0_5f_Chunk
{
    internal long Call_count()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return this.Field_items.Size;
    }
}
internal sealed partial class Class_u0_Bag_of_u0_5f_Chunk
{
    internal GuestOption<Class_u0_Chunk> Call_swap(Class_u0_Chunk Local_next_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        GuestOption<Class_u0_Chunk> Local_old_1 = OwnedMove.Replace(ref this.Field_last, GuestOption<Class_u0_Chunk>.None());
        this.Field_last = GuestOption<Class_u0_Chunk>.Some(OwnedMove.Take(ref Local_next_0));
        return OwnedMove.Take(ref Local_old_1);
    }
}
internal sealed partial class Class_u0_Row_of_int
{
    internal void Call_add(long Local_item_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        this.Field_items.Add(Local_item_0);
    }
}
internal sealed partial class Class_u0_Row_of_int
{
    internal GuestArray<long> Call_drain()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        GuestArray<long> Local_old_0 = OwnedMove.Replace(ref this.Field_items, new GuestArray<long>());
        this.Field_items = new GuestArray<long>();
        return OwnedMove.Take(ref Local_old_0);
    }
}
internal sealed partial class Class_u0_Row_of_int
{
    public long Call_count()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return this.Field_items.Size;
    }
}
internal sealed partial class Class_u0_Row_of_int
{
    public GuestOption<long> Call_first()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return this.Field_items.GetCopy(0L);
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_fold_of_int_int(GuestArray<long> Local_from_0, long Local_start_1, Func<long, long, long> Local_step_2)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        long Local_sum_3 = Local_start_1;
        for (long Local_i_4 = 0L; (Local_i_4 < Local_from_0.Size); Local_i_4 = checked(Local_i_4 + 1L))
        {
            Local_sum_3 = Local_step_2(Local_sum_3, Local_from_0.Get(Local_i_4));
        }
        return Local_sum_3;
    }
}
internal static partial class NominalProgram
{
    internal static Func<long, bool> Call_u0_compose_of_int_int_bool(Func<long, bool> Local_outer_0, Func<long, long> Local_inner_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return ((Func<Func<long, bool>, Func<long, long>, Func<long, bool>>)((Func<long, bool> Local_outer_3, Func<long, long> Local_inner_4) => ((Func<long, bool>)((long Local_value_2) => Local_outer_3(Local_inner_4(Local_value_2))))))(OwnedMove.Take(ref Local_outer_0), OwnedMove.Take(ref Local_inner_1));
    }
}
internal static partial class NominalProgram
{
    internal static Func<long, long> Call_u0_compose_of_int_int_int(Func<long, long> Local_outer_0, Func<long, long> Local_inner_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return ((Func<Func<long, long>, Func<long, long>, Func<long, long>>)((Func<long, long> Local_outer_3, Func<long, long> Local_inner_4) => ((Func<long, long>)((long Local_value_2) => Local_outer_3(Local_inner_4(Local_value_2))))))(OwnedMove.Take(ref Local_outer_0), OwnedMove.Take(ref Local_inner_1));
    }
}
