// Generated from checked Atto nominal ownership and types.
#pragma warning disable CS0162, CS1718 // `x != x` finds NaN, and constants decide some branches.
#nullable enable
using System;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
namespace Oreslang.Generated.Doubles;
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
    internal bool SomeIs(T other) => present && Ores.Net.Runtime.AttoDouble.Same(value, other);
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
    internal bool OkIs(T other) => tag == 1 && Ores.Net.Runtime.AttoDouble.Same(value, other);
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

internal readonly record struct Enum_u0_Shape(long Tag)
{
    internal double F0_0 { get; init; }
    internal double F1_0 { get; init; }
    public bool Equals(Enum_u0_Shape other) => Tag == other.Tag && F0_0 == other.F0_0 && F1_0 == other.F1_0;
    public override int GetHashCode() => Tag.GetHashCode();
    internal void Write(StringBuilder cells)
    {
        GuestCells.Write(cells, Tag);
        if (Tag == 0L) GuestCells.Write(cells, BitConverter.DoubleToInt64Bits(F0_0));
        if (Tag == 1L) GuestCells.Write(cells, BitConverter.DoubleToInt64Bits(F1_0));
    }
    internal static Enum_u0_Shape Read(ref ReadOnlySpan<char> cells)
    {
        long tag = GuestCells.ReadInt(ref cells);
        return tag switch
        {
            0L => new Enum_u0_Shape(tag) { F0_0 = BitConverter.Int64BitsToDouble(GuestCells.ReadInt(ref cells)) },
            1L => new Enum_u0_Shape(tag) { F1_0 = BitConverter.Int64BitsToDouble(GuestCells.ReadInt(ref cells)) },
            _ => throw new InvalidOperationException("unknown enum value")
        };
    }
    public string Encode() { var cells = new StringBuilder(); Write(cells); return cells.ToString(); }
    public static Enum_u0_Shape Decode(string text) { ReadOnlySpan<char> cells = text; return Read(ref cells); }
}
internal readonly record struct Enum_u0_Held(long Tag)
{
    internal Enum_u0_Shape F1_0 { get; init; }
    internal string F1_1 { get; init; } = "";
    internal void Write(StringBuilder cells)
    {
        GuestCells.Write(cells, Tag);
        if (Tag == 1L) F1_0.Write(cells);
        if (Tag == 1L) GuestCells.Write(cells, F1_1);
    }
    internal static Enum_u0_Held Read(ref ReadOnlySpan<char> cells)
    {
        long tag = GuestCells.ReadInt(ref cells);
        return tag switch
        {
            0L => new Enum_u0_Held(tag),
            1L => new Enum_u0_Held(tag) { F1_0 = Enum_u0_Shape.Read(ref cells), F1_1 = GuestCells.ReadText(ref cells) },
            _ => throw new InvalidOperationException("unknown enum value")
        };
    }
    public string Encode() { var cells = new StringBuilder(); Write(cells); return cells.ToString(); }
    public static Enum_u0_Held Decode(string text) { ReadOnlySpan<char> cells = text; return Read(ref cells); }
}
internal delegate T GuestCellReader<T>(ref ReadOnlySpan<char> cells);

internal static class GuestCells
{
    internal static void Write(StringBuilder cells, long value) => cells.Append(Raw(new Span<long>(ref value)));
    internal static Span<char> Raw(Span<long> values) =>
        System.Runtime.InteropServices.MemoryMarshal.Cast<long, char>(values);
    internal static void Write(StringBuilder cells, bool value) => Write(cells, value ? 1L : 0L);
    internal static void Write(StringBuilder cells, string value)
    {
        Write(cells, (long)value.Length);
        cells.Append(value);
    }
    internal static void Write(StringBuilder cells, string[] values)
    {
        Write(cells, (long)values.Length);
        foreach (string value in values) Write(cells, value);
    }
    internal static string[] ReadTexts(ref ReadOnlySpan<char> cells)
    {
        var values = new string[checked((int)ReadInt(ref cells))];
        for (int i = 0; i < values.Length; i++) values[i] = ReadText(ref cells);
        return values;
    }
    internal static long ReadInt(ref ReadOnlySpan<char> cells)
    {
        long value = 0;
        cells[..4].CopyTo(Raw(new Span<long>(ref value)));
        cells = cells[4..];
        return value;
    }
    internal static string ReadText(ref ReadOnlySpan<char> cells)
    {
        int length = checked((int)ReadInt(ref cells));
        string value = cells[..length].ToString();
        cells = cells[length..];
        return value;
    }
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
internal class Error_u0_TooHot : Ores.Net.Runtime.GuestError
{
    internal readonly double Field_degrees;
    internal Error_u0_TooHot(string message, double value_degrees, string name = "TooHot") : base(name, message)
    {
        Field_degrees = value_degrees;
    }
}
internal sealed partial class Class_u0_Body
{
    internal double Field_x;
    internal double Field_v;
    internal readonly long Field_id;
    internal Class_u0_Body(double Local_x_0, double Local_v_1, long Local_id_2)
    {
        this.Field_x = Local_x_0;
        this.Field_v = Local_v_1;
        this.Field_id = Local_id_2;
    }
    internal void Call_step(double Local_dt_0)
    {
        this.Field_x = (this.Field_x + (this.Field_v * Local_dt_0));
        return;
    }
}
internal sealed partial class Class_u0_World
{
    private Columns_u0_Body Field_bodies;
    private GuestArray<double> Field_log;
    internal Class_u0_World()
    {
        this.Field_bodies = new Columns_u0_Body();
        this.Field_log = new GuestArray<double>();
    }
    internal void Call_add(double Local_v_0)
    {
        this.Field_bodies.Add(new Class_u0_Body(0.5D, Local_v_0, this.Field_bodies.Size));
        return;
    }
    internal void Call_tick(double Local_dt_0)
    {
        foreach (Class_row_of_u0_Body Local_b_1 in this.Field_bodies.Entries)
        {
            Local_b_1.Call_step(Local_dt_0);
        }
        this.Field_log.Add(this.Call_total());
        return;
    }
    internal double Call_total()
    {
        double Local_sum_0 = 0D;
        foreach (Class_row_of_u0_Body Local_b_1 in this.Field_bodies.Entries)
        {
            Local_sum_0 = (Local_sum_0 + Local_b_1.Field_x);
        }
        return Local_sum_0;
    }
    internal double Call_logged()
    {
        double Local_sum_0 = 0D;
        foreach (double Local_x_1 in this.Field_log.Entries)
        {
            Local_sum_0 = (Local_sum_0 + Local_x_1);
        }
        return Local_sum_0;
    }
}
internal sealed partial class Class_u0_Sample
{
    internal double Field_at;
    internal double Field_weight;
    internal Class_u0_Sample(double Local_at, double Local_weight)
    {
        this.Field_at = Local_at;
        this.Field_weight = Local_weight;
    }
    internal double Call_scaled()
    {
        return (this.Field_at * this.Field_weight);
    }
}
internal sealed partial class Class_u0_Body
{
    internal Class_u0_Body(Columns_u0_Body store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
        this.Field_v = store.Column_v[at];
        this.Field_id = store.Column_id[at];
    }
    internal void AddTo(Columns_u0_Body store) => store.Add(this.Field_x, this.Field_v, this.Field_id);
    internal void PutInto(Columns_u0_Body store, int at)
    {
        store.Column_x[at] = this.Field_x;
        store.Column_v[at] = this.Field_v;
        store.Column_id[at] = this.Field_id;
    }
}
internal readonly partial struct Class_row_of_u0_Body(Columns_u0_Body store, int at)
{
    private readonly Columns_u0_Body store = store;
    private readonly int at = at;
    internal double Field_x => store.Column_x[at];
    internal void Set_x(double value) => store.Column_x[at] = value;
    internal double Field_v => store.Column_v[at];
    internal void Set_v(double value) => store.Column_v[at] = value;
    internal long Field_id => store.Column_id[at];
    internal Class_u0_Body Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_Body
{
    private int count;
    internal double[] Column_x = [];
    internal double[] Column_v = [];
    internal long[] Column_id = [];
    internal Columns_u0_Body() { }
    internal Columns_u0_Body(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_Body At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
        Array.Resize(ref Column_v, length);
        Array.Resize(ref Column_id, length);
    }
    internal void Add(Class_u0_Body row) => row.AddTo(this);
    internal void Add(double Local_x, double Local_v, long Local_id)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        Column_v[at] = Local_v;
        Column_id[at] = Local_id;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_Body row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        Column_v[at] = Column_v[last];
        Column_id[at] = Column_id[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_Body store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_Body Current => new(store, at);
    }
}
internal static partial class NominalProgram
{
    public static long Run() => Call_u0_main();
    internal static double Call_u0_half(long Local_n_0)
    {
        return ((double)(Local_n_0) / (double)(2L));
    }
    internal static double Call_u0_area(Enum_u0_Shape Local_s_0)
    {
        return (Local_s_0 is var __match_1 ? __match_1.Tag == 0L && __match_1.F0_0 is var Local_r_2 ? ((3D * Local_r_2) * Local_r_2) : __match_1.Tag == 1L && __match_1.F1_0 is var Local_a_3 ? (Local_a_3 * Local_a_3) : throw new InvalidOperationException("no match arm accepted the value") : throw new InvalidOperationException("no match arm accepted the value"));
    }
    internal static double Call_u0_apply(Func<double, double> Local_f_0, double Local_x_1)
    {
        return Local_f_0(Local_x_1);
    }
    internal static GuestOption<double> Call_u0_positive(double Local_x_0)
    {
        return ((Local_x_0 > (double)(0L)) ? GuestOption<double>.Some(Local_x_0) : GuestOption<double>.None());
    }
    internal static long Call_u0_double(long Local_n_0)
    {
        return checked(Local_n_0 * 2L);
    }
    internal static long Call_u0_arithmetic()
    {
        if ((((NominalProgram.Call_u0_half(5L) != 2.5D) || (NominalProgram.Call_u0_half(-5L) != (-(2.5D)))) || (NominalProgram.Call_u0_half(4L) != 2D)))
        {
            return 1L;
        }
        double Local_inf_0 = ((double)(1L) / (double)(0L));
        double Local_nan_1 = ((double)(0L) / (double)(0L));
        if ((!(((Local_inf_0 > 1.7E+308D))) || !((((-(Local_inf_0)) < (-(1.7E+308D)))))))
        {
            return 2L;
        }
        if (((((((Local_nan_1 == Local_nan_1) || !(((Local_nan_1 != Local_nan_1)))) || (Local_nan_1 < 1D)) || (Local_nan_1 > 1D)) || (Local_nan_1 <= Local_nan_1)) || (Local_nan_1 >= Local_nan_1)))
        {
            return 3L;
        }
        double Local_zero_2 = 0D;
        if ((((-(Local_zero_2)) != Local_zero_2) || ((1D / (-(Local_zero_2))) != (-(Local_inf_0)))))
        {
            return 4L;
        }
        if ((((0.1D + 0.2D) == 0.3D) || ((0.1D + 0.2D) != 0.30000000000000004D)))
        {
            return 5L;
        }
        if (((((1500D != 1500D) || (0.25D != 0.25D)) || ((1000.5D - 0.5D) != (1D * 1000D))) || (100D != (double)(100L))))
        {
            return 6L;
        }
        return 42L;
    }
    internal static long Call_u0_mixing()
    {
        long Local_n_0 = 7L;
        double Local_x_1 = 1.5D;
        Local_x_1 = (Local_x_1 + (double)(Local_n_0));
        if ((Local_x_1 != 8.5D))
        {
            return 1L;
        }
        Local_x_1 = (((double)(Local_n_0) * Local_x_1) - (double)(1L));
        if ((Local_x_1 != 58.5D))
        {
            return 2L;
        }
        if (((((double)(Local_n_0) / 2D) != 3.5D) || (((double)(7L) / (double)(2L)) != 3.5D)))
        {
            return 3L;
        }
        if ((((!(((Local_x_1 > (double)(58L)))) || (Local_x_1 < (double)(0L))) || (2D != (double)(2L))) || !((((double)(-3L) == (-(3D)))))))
        {
            return 4L;
        }
        long Local_large_2 = 9007199254740993L;
        if (((1D * (double)(Local_large_2)) != 9007199254740992D))
        {
            return 5L;
        }
        long Local_least_3 = checked(-9223372036854775807L - 1L);
        if ((((double)(Local_least_3) / (double)(-1L)) != 9.223372036854776E+18D))
        {
            return 6L;
        }
        if ((((double)(1L) + (((double)(Local_n_0) / (double)(2L)) * (double)(2L))) != (double)(8L)))
        {
            return 7L;
        }
        return 42L;
    }
    internal static long Call_u0_columns()
    {
        Class_u0_World Local_w_0 = new Class_u0_World();
        Local_w_0.Call_add(1D);
        Local_w_0.Call_add((-(2D)));
        Local_w_0.Call_add(0.25D);
        for (long Local_i_1 = 0L; (Local_i_1 < 4L); Local_i_1 = checked(Local_i_1 + 1L))
        {
            Local_w_0.Call_tick(0.5D);
        }
        if (((Local_w_0.Call_total() != 0D) || (Local_w_0.Call_logged() != 2.25D)))
        {
            return 1L;
        }
        Columns_u0_Sample Local_samples_2 = new Columns_u0_Sample();
        Local_samples_2.Add(2.5D, 2D);
        Local_samples_2.Add(new Class_u0_Sample(Local_weight: 4D, Local_at: 0.5D));
        Local_samples_2.At(1L).Set_at((Local_samples_2.At(1L).Field_at + Local_samples_2.At(0L).Field_weight));
        Local_samples_2.At(1L).Set_at(checked(Local_samples_2.At(1L).Field_at + 1D));
        if (((Local_samples_2.At(0L).Call_scaled() != 5D) || (Local_samples_2.At(1L).Call_scaled() != 14D)))
        {
            return 2L;
        }
        return 42L;
    }
    internal static long Call_u0_containers()
    {
        if (((NominalProgram.Call_u0_area((new Enum_u0_Shape(0L) { F0_0 = 2D })) + NominalProgram.Call_u0_area((new Enum_u0_Shape(1L) { F1_0 = 1.5D }))) != 14.25D))
        {
            return 1L;
        }
        double Local_scale_0 = 1.5D;
        if ((NominalProgram.Call_u0_apply(((Func<double, double>)((double Local_x_1) => (Local_x_1 * Local_scale_0))), 3D) != 4.5D))
        {
            return 2L;
        }
        if (((NominalProgram.Call_u0_positive(0.25D).UnwrapOr(9D) != 0.25D) || (NominalProgram.Call_u0_positive((-(1D))).UnwrapOr(9.5D) != 9.5D)))
        {
            return 3L;
        }
        double Local_count_2 = 0.5D;
        Local_count_2 = checked(Local_count_2 + 1D);
        Local_count_2 = (Local_count_2 + (double)(2L));
        if ((Local_count_2 != 3.5D))
        {
            return 4L;
        }
        Local_count_2 = checked(Local_count_2 - 1D);
        Local_count_2 = checked(Local_count_2 + 1.25D);
        Local_count_2 = checked(Local_count_2 - 1L);
        if ((Local_count_2 != 2.75D))
        {
            return 5L;
        }
        Class_u0_Cell_of_double Local_cell_3 = NominalProgram.Call_u0_twice_of_double(2.5D);
        if ((Local_cell_3.Field_value != 2.5D))
        {
            return 6L;
        }
        GuestArray<double> Local_xs_4 = GuestArray<double>.Of(1D, 2D);
        Local_xs_4.Set(1L, (Local_xs_4.Get(0L) / (double)(4L)));
        Local_xs_4.Add((-(0.5D)));
        if ((((Local_xs_4.Get(1L) + Local_xs_4.Get(2L)) != (-(0.25D))) || (Local_xs_4.Size != 3L)))
        {
            return 7L;
        }
        var __tuple_5 = new GuestTuple2<double>(1.5D, 2.5D);
        double Local_left_6 = __tuple_5.Get(0L);
        double Local_right_7 = __tuple_5.Get(1L);
        if (((Local_left_6 + Local_right_7) != 4D))
        {
            return 8L;
        }
        if ((NominalProgram.Call_u0_double(21L) != 42L))
        {
            return 9L;
        }
        double Local_double_8 = 2D;
        if (((Local_double_8 * (double)(2L)) != 4D))
        {
            return 10L;
        }
        Ores.Net.Runtime.GuestError Local_error_9 = new Error_u0_TooHot("hot", 41.5D);
        if ((((Error_u0_TooHot)Local_error_9).Field_degrees != 41.5D))
        {
            return 11L;
        }
        return 42L;
    }
    internal static long Call_u0_equality()
    {
        double Local_nan_0 = ((double)(0L) / (double)(0L));
        if ((((new Enum_u0_Shape(0L) { F0_0 = Local_nan_0 }) == (new Enum_u0_Shape(0L) { F0_0 = Local_nan_0 })) || ((new Enum_u0_Shape(0L) { F0_0 = 0D }) != (new Enum_u0_Shape(0L) { F0_0 = (-(0D)) }))))
        {
            return 1L;
        }
        if ((((new Enum_u0_Shape(0L) { F0_0 = 1D }) == (new Enum_u0_Shape(1L) { F1_0 = 1D })) || ((new Enum_u0_Shape(0L) { F0_0 = 1.5D }) != (new Enum_u0_Shape(0L) { F0_0 = 1.5D }))))
        {
            return 2L;
        }
        Enum_u0_Held Local_a_1 = (new Enum_u0_Held(1L) { F1_0 = (new Enum_u0_Shape(0L) { F0_0 = Local_nan_0 }), F1_1 = "n" });
        Enum_u0_Held Local_b_2 = (new Enum_u0_Held(1L) { F1_0 = (new Enum_u0_Shape(0L) { F0_0 = (-(0D)) }), F1_1 = "n" });
        if (((Local_a_1 == Local_a_1) || (Local_b_2 != (new Enum_u0_Held(1L) { F1_0 = (new Enum_u0_Shape(0L) { F0_0 = 0D }), F1_1 = "n" }))))
        {
            return 3L;
        }
        if (((new Enum_u0_Held(0L) != new Enum_u0_Held(0L)) || (new Enum_u0_Held(0L) == Local_b_2)))
        {
            return 4L;
        }
        GuestOption<double> Local_some_3 = NominalProgram.Call_u0_positive(((double)(1L) / (double)(0L)));
        if ((!Local_some_3.SomeIs(((double)(1L) / (double)(0L))) || Local_some_3.SomeIs(2D)))
        {
            return 5L;
        }
        return 42L;
    }
    internal static long Call_u0_replaced()
    {
        GuestArray<double> Local_xs_0 = GuestArray<double>.Of(1D, 2D);
        double Local_seen_1 = 0D;
        for (long Local_i_2 = 0L; (Local_i_2 < 3L); Local_i_2 = checked(Local_i_2 + 1L))
        {
            Local_seen_1 = ((Local_seen_1 + Local_xs_0.Get(0L)) + Local_xs_0.Get(checked(Local_xs_0.Size - 1L)));
            Local_xs_0 = GuestArray<double>.Of(((double)(Local_i_2) / (double)(2L)), 4D);
        }
        return ((Local_seen_1 == 11.5D) ? 42L : 1L);
    }
    internal static long Call_u0_text()
    {
        if (((Ores.Net.Runtime.AttoDouble.Text(((double)(4L) / (double)(2L))) != "2.0") || (Ores.Net.Runtime.AttoDouble.Text((0.1D + 0.2D)) != "0.30000000000000004")))
        {
            return 1L;
        }
        if ((((Ores.Net.Runtime.AttoDouble.Text(10000000000000000D) != "1.0e16") || (Ores.Net.Runtime.AttoDouble.Text(9999999999999998D) != "9999999999999998.0")) || (Ores.Net.Runtime.AttoDouble.Text(1000000000000000D) != "1000000000000000.0")))
        {
            return 2L;
        }
        if ((((Ores.Net.Runtime.AttoDouble.Text(0.0001D) != "0.0001") || (Ores.Net.Runtime.AttoDouble.Text(1E-05D) != "1.0e-5")) || (Ores.Net.Runtime.AttoDouble.Text(1.25E-07D) != "1.25e-7")))
        {
            return 3L;
        }
        if (((((Ores.Net.Runtime.AttoDouble.Text(((double)(1L) / (double)(0L))) != "Infinity") || (Ores.Net.Runtime.AttoDouble.Text(((double)(-1L) / (double)(0L))) != "-Infinity")) || (Ores.Net.Runtime.AttoDouble.Text(((double)(0L) / (double)(0L))) != "NaN")) || (Ores.Net.Runtime.AttoDouble.Text((-(0D))) != "-0.0")))
        {
            return 4L;
        }
        if (((Ores.Net.Runtime.AttoDouble.Text(5E-324D) != "5.0e-324") || (Ores.Net.Runtime.AttoDouble.Text(1.7976931348623157E+308D) != "1.7976931348623157e308")))
        {
            return 5L;
        }
        double Local_x_0 = (-(123.456D));
        if ((Ores.Net.Runtime.AttoDouble.Text(Local_x_0) != "-123.456"))
        {
            return 6L;
        }
        return 42L;
    }
    internal static long Call_u0_taken()
    {
        double Local_x_0 = 1.5D;
        double Local_y_1 = Local_x_0;
        if ((Local_y_1 != 1.5D))
        {
            return 1L;
        }
        return 42L;
    }
    internal static long Call_u0_main()
    {
        GuestText.Print(Ores.Net.Runtime.AttoDouble.Text(1.5D));
        GuestText.PrintPart(Ores.Net.Runtime.AttoDouble.Text(2D));
        GuestText.Print("");
        return checked(checked(checked(checked(checked(checked(checked(checked(NominalProgram.Call_u0_arithmetic() + NominalProgram.Call_u0_mixing()) + NominalProgram.Call_u0_columns()) + NominalProgram.Call_u0_containers()) + NominalProgram.Call_u0_equality()) + NominalProgram.Call_u0_replaced()) + NominalProgram.Call_u0_text()) + NominalProgram.Call_u0_taken()) - checked(7L * 42L));
    }
}
internal sealed partial class Class_u0_Sample
{
    internal Class_u0_Sample(Columns_u0_Sample store, int at, byte _)
    {
        this.Field_at = store.Column_at[at];
        this.Field_weight = store.Column_weight[at];
    }
    internal void AddTo(Columns_u0_Sample store) => store.Add(this.Field_at, this.Field_weight);
    internal void PutInto(Columns_u0_Sample store, int at)
    {
        store.Column_at[at] = this.Field_at;
        store.Column_weight[at] = this.Field_weight;
    }
}
internal readonly partial struct Class_row_of_u0_Sample(Columns_u0_Sample store, int at)
{
    private readonly Columns_u0_Sample store = store;
    private readonly int at = at;
    internal double Field_at => store.Column_at[at];
    internal void Set_at(double value) => store.Column_at[at] = value;
    internal double Field_weight => store.Column_weight[at];
    internal void Set_weight(double value) => store.Column_weight[at] = value;
    internal Class_u0_Sample Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_Sample
{
    private int count;
    internal double[] Column_at = [];
    internal double[] Column_weight = [];
    internal Columns_u0_Sample() { }
    internal Columns_u0_Sample(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_Sample At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_at, length);
        Array.Resize(ref Column_weight, length);
    }
    internal void Add(Class_u0_Sample row) => row.AddTo(this);
    internal void Add(double Local_at, double Local_weight)
    {
        int at = count;
        if (at == Column_at.Length) Grow();
        Column_at[at] = Local_at;
        Column_weight[at] = Local_weight;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_Sample row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_at[at] = Column_at[last];
        Column_weight[at] = Column_weight[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_Sample store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_Sample Current => new(store, at);
    }
}
internal sealed partial class Class_u0_Cell_of_double
{
    internal readonly double Field_value;
    internal Class_u0_Cell_of_double(double Local_value)
    {
        this.Field_value = Local_value;
    }
}
internal readonly partial struct Class_row_of_u0_Body
{
    internal void Call_step(double Local_dt_0)
    {
        this.Set_x((this.Field_x + (this.Field_v * Local_dt_0)));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_Sample
{
    internal double Call_scaled()
    {
        return (this.Field_at * this.Field_weight);
    }
}
internal static partial class NominalProgram
{
    internal static Class_u0_Cell_of_double Call_u0_twice_of_double(double Local_value_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return new Class_u0_Cell_of_double(Local_value_0);
    }
}
internal readonly struct GuestTuple2<T>
{
    private readonly T slot0;
    private readonly T slot1;
    internal GuestTuple2(T item0, T item1)
    {
        slot0 = item0;
        slot1 = item1;
    }
    internal T Get(long index) => index switch
    {
        0L => slot0,
        1L => slot1,
        _ => throw new IndexOutOfRangeException("tuple index out of bounds")
    };
}
