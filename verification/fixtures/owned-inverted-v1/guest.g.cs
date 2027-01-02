// Generated from checked Atto nominal ownership and types.
#nullable enable
using System;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
namespace Oreslang.Generated.Inverted;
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

internal readonly record struct Enum_u0_EnumsKind(long Tag)
{
}
internal readonly record struct Enum_u0_StructsKind(long Tag)
{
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
internal sealed partial class Class_u0_Particle
{
    internal long Field_x;
    internal long Field_v;
    internal readonly long Field_id;
    internal Class_u0_Particle(long Local_x_0, long Local_v_1, long Local_id_2)
    {
        this.Field_x = Local_x_0;
        this.Field_v = Local_v_1;
        this.Field_id = Local_id_2;
    }
    internal void Call_step(long Local_dt_0)
    {
        this.Field_x = checked(this.Field_x + checked(this.Field_v * Local_dt_0));
        return;
    }
    internal long Call_energy()
    {
        return checked(this.Field_v * this.Field_v);
    }
    internal long Call_twice()
    {
        return checked(this.Call_energy() * 2L);
    }
}
internal sealed partial class Class_u0_Point
{
    internal long Field_x;
    internal long Field_y;
    internal Class_u0_Point(long Local_x, long Local_y)
    {
        this.Field_x = Local_x;
        this.Field_y = Local_y;
    }
    internal long Call_total()
    {
        return checked(this.Field_x + this.Field_y);
    }
    internal void Call_shift(long Local_by_0)
    {
        this.Field_x = checked(this.Field_x + Local_by_0);
        return;
    }
}
internal sealed partial class Class_u0_OrdinaryArrayCell
{
    internal long Field_n;
    internal readonly string Field_name;
    internal readonly bool Field_live;
    internal Class_u0_OrdinaryArrayCell(long Local_n_0, string Local_name_1, bool Local_live_2)
    {
        this.Field_n = Local_n_0;
        this.Field_name = Local_name_1;
        this.Field_live = Local_live_2;
    }
    internal void Call_grow(long Local_by_0)
    {
        if ((this.Field_live))
        {
            this.Field_n = checked(this.Field_n + Local_by_0);
        }
        return;
    }
}
internal sealed partial class Class_u0_OrdinaryColumnsCell
{
    internal long Field_n;
    internal readonly string Field_name;
    internal readonly bool Field_live;
    internal Class_u0_OrdinaryColumnsCell(long Local_n_0, string Local_name_1, bool Local_live_2)
    {
        this.Field_n = Local_n_0;
        this.Field_name = Local_name_1;
        this.Field_live = Local_live_2;
    }
    internal void Call_grow(long Local_by_0)
    {
        if ((this.Field_live))
        {
            this.Field_n = checked(this.Field_n + Local_by_0);
        }
        return;
    }
}
internal sealed partial class Class_u0_ReceiversBall
{
    internal long Field_x;
    internal Class_u0_ReceiversBall(long Local_x_0)
    {
        this.Field_x = Local_x_0;
    }
    internal long Call_twice()
    {
        return checked(this.Field_x * 2L);
    }
    internal void Call_move(long Local_by_0)
    {
        this.Field_x = checked(this.Field_x + Local_by_0);
        return;
    }
    internal void Call_jump()
    {
        this.Call_move(100L);
        return;
    }
    internal void Call_shrink(long Local_by_0)
    {
        this.Field_x = checked(this.Field_x - Local_by_0);
        return;
    }
}
internal sealed partial class Class_u0_ReceiversWorld
{
    private Columns_u0_ReceiversBall Field_balls;
    internal Class_u0_ReceiversWorld()
    {
        this.Field_balls = new Columns_u0_ReceiversBall();
    }
    internal void Call_add(long Local_x_0)
    {
        this.Field_balls.Add(new Class_u0_ReceiversBall(Local_x_0));
        return;
    }
    internal void Call_tick()
    {
        foreach (Class_row_of_u0_ReceiversBall Local_b_0 in this.Field_balls.Entries)
        {
            Local_b_0.Call_jump();
        }
        this.Field_balls.At(0L).Call_shrink(1L);
        return;
    }
    internal long Call_sum()
    {
        long Local_total_0 = 0L;
        foreach (Class_row_of_u0_ReceiversBall Local_b_1 in this.Field_balls.Entries)
        {
            Local_total_0 = checked(Local_total_0 + Local_b_1.Call_twice());
        }
        return Local_total_0;
    }
}
internal sealed partial class Class_u0_OrderLog
{
    internal long Field_n = 0L;
    internal Class_u0_OrderLog()
    {
    }
    internal long Call_next(long Local_d_0)
    {
        this.Field_n = checked(checked(this.Field_n * 10L) + Local_d_0);
        return Local_d_0;
    }
}
internal sealed partial class Class_u0_ConstructorUsesSelfNode
{
    internal long Field_a;
    internal long Field_b = 3L;
    internal Class_u0_ConstructorUsesSelfNode(long Local_a_0)
    {
        this.Field_a = Local_a_0;
        this.Call_grow();
    }
    private void Call_grow()
    {
        this.Field_a = checked(this.Field_a * this.Field_b);
        this.Field_b = 4L;
        return;
    }
}
internal sealed partial class Class_u0_FieldsAndParametersWorld
{
    private Columns_u0_Particle Field_ps = new Columns_u0_Particle();
    private long Field_time = 0L;
    internal Class_u0_FieldsAndParametersWorld()
    {
    }
    internal void Call_add(long Local_x_0, long Local_v_1)
    {
        this.Field_ps.Add(new Class_u0_Particle(Local_x_0, Local_v_1, this.Field_ps.Size));
        return;
    }
    internal void Call_tick(long Local_dt_0)
    {
        foreach (Class_row_of_u0_Particle Local_p_1 in this.Field_ps.Entries)
        {
            Local_p_1.Call_step(Local_dt_0);
        }
        this.Field_time = checked(this.Field_time + Local_dt_0);
        return;
    }
    internal long Call_sum()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return checked(NominalProgram.Call_u0_fields_and_parameters_total(this.Field_ps) + this.Field_time);
    }
}
internal interface Class_u0_EnumsSized
{
    long Call_size_of();
}
internal sealed partial class Class_u0_EnumsJob : Class_u0_EnumsSized
{
    internal Enum_u0_EnumsKind Field_kind;
    internal readonly long Field_cost;
    internal Class_u0_EnumsJob(Enum_u0_EnumsKind Local_kind_0, long Local_cost_1)
    {
        this.Field_kind = Local_kind_0;
        this.Field_cost = Local_cost_1;
    }
    public long Call_size_of()
    {
        return this.Field_cost;
    }
}
internal interface Class_u0_RecursionTotal
{
    long Call_total(long Local_k);
}
internal sealed partial class Class_u0_RecursionGrid : Class_u0_RecursionTotal
{
    private Columns_u0_Point Field_ps = new Columns_u0_Point();
    internal Class_u0_RecursionGrid()
    {
    }
    internal void Call_fill(long Local_n_0)
    {
        for (long Local_i_1 = 0L; (Local_i_1 < Local_n_0); Local_i_1 = checked(Local_i_1 + 1L))
        {
            this.Field_ps.Add(Local_i_1, checked(Local_i_1 * 2L));
        }
        return;
    }
    public long Call_total(long Local_k_0)
    {
        return NominalProgram.Call_u0_recursion_down(this.Field_ps, Local_k_0);
    }
}
internal sealed partial class Class_u0_IndexLoopsTwo
{
    private Columns_u0_Point Field_a = new Columns_u0_Point();
    private Columns_u0_Point Field_b = new Columns_u0_Point();
    internal Class_u0_IndexLoopsTwo()
    {
    }
    internal void Call_fill(long Local_n_0)
    {
        for (long Local_i_1 = 0L; (Local_i_1 < Local_n_0); Local_i_1 = checked(Local_i_1 + 1L))
        {
            this.Field_a.Add(Local_i_1, 1L);
            this.Field_b.Add(checked(Local_i_1 * 10L), 2L);
        }
        return;
    }
    internal void Call_mix()
    {
        for (long Local_i_0 = 0L; (Local_i_0 < this.Field_a.Size); Local_i_0 = checked(Local_i_0 + 1L))
        {
            this.Field_a.At(Local_i_0).Set_x(checked(this.Field_a.At(Local_i_0).Field_x + this.Field_b.At(Local_i_0).Field_x));
            this.Field_b.At(Local_i_0).Set_y(checked(this.Field_a.At(Local_i_0).Field_y + Local_i_0));
        }
        return;
    }
    internal long Call_sum()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return checked(checked(NominalProgram.Call_u0_index_loops_cross(Local_b_1: this.Field_a, Local_a_0: this.Field_b) * 100L) + NominalProgram.Call_u0_index_loops_cross(this.Field_a, this.Field_b));
    }
}
internal sealed partial class Class_u0_LambdasPoint
{
    internal long Field_x;
    internal long Field_y;
    internal Class_u0_LambdasPoint(long Local_x_0, long Local_y_1)
    {
        this.Field_x = Local_x_0;
        this.Field_y = Local_y_1;
    }
    internal long Call_apply(Func<long, long> Local_f_0)
    {
        return checked(Local_f_0(this.Field_x) + Local_f_0(this.Field_y));
    }
    internal void Call_change(Func<long, long> Local_f_0)
    {
        this.Field_x = Local_f_0(this.Field_x);
        return;
    }
    internal long Call_scaled(long Local_by_0)
    {
        long Local_x_1 = this.Field_x;
        Func<long, long> Local_g_3 = ((Func<long, long>)((long Local_n_2) => checked(checked(Local_n_2 * Local_by_0) + Local_x_1)));
        return Local_g_3(this.Field_y);
    }
    internal long Call_counted()
    {
        long Local_n_0 = this.Field_x;
        Func<long> Local_g_1 = ((Func<long>)(() => {
Local_n_0 = checked(Local_n_0 + 1L);
return Local_n_0;
}));
        return checked(Local_g_1() + Local_g_1());
    }
}
internal sealed partial class Class_u0_StructsPoint
{
    internal long Field_x;
    internal long Field_y;
    internal Class_u0_StructsPoint(long Local_x, long Local_y)
    {
        this.Field_x = Local_x;
        this.Field_y = Local_y;
    }
    internal long Call_scaled(long Local_by_0)
    {
        return checked(this.Call_total() * Local_by_0);
    }
    internal long Call_total()
    {
        return checked(this.Field_x + this.Field_y);
    }
    internal void Call_shift(long Local_by_0)
    {
        this.Field_x = checked(this.Field_x + Local_by_0);
        return;
    }
}
internal sealed partial class Class_u0_StructsPlain
{
    internal readonly long Field_x;
    internal long Field_y;
    internal Class_u0_StructsPlain(long Local_x, long Local_y)
    {
        this.Field_x = Local_x;
        this.Field_y = Local_y;
    }
    internal void Call_up()
    {
        this.Field_y = checked(this.Field_y + 1L);
        return;
    }
}
internal sealed partial class Class_u0_StructsLog
{
    internal long Field_n = 0L;
    internal Class_u0_StructsLog()
    {
    }
    internal long Call_next()
    {
        this.Field_n = checked(this.Field_n + 1L);
        return this.Field_n;
    }
}
internal sealed partial class Class_u0_StructsNamed
{
    internal readonly long Field_x;
    internal readonly string Field_name;
    internal Class_u0_StructsNamed(long Local_x, string Local_name)
    {
        this.Field_x = Local_x;
        this.Field_name = Local_name;
    }
}
internal sealed partial class Class_u0_StructsLine
{
    internal Class_u0_StructsNamed Field_a;
    internal Class_u0_StructsNamed Field_b;
    internal Class_u0_StructsLine(Class_u0_StructsNamed Local_a, Class_u0_StructsNamed Local_b)
    {
        this.Field_a = Local_a;
        this.Field_b = Local_b;
    }
}
internal interface Class_u0_StructsSized
{
    long Call_area();
}
internal sealed partial class Class_u0_StructsBox : Class_u0_StructsSized
{
    internal readonly long Field_w;
    internal readonly long Field_h;
    internal Class_u0_StructsBox(long Local_w, long Local_h)
    {
        this.Field_w = Local_w;
        this.Field_h = Local_h;
    }
    public long Call_area()
    {
        return checked(this.Field_w * this.Field_h);
    }
}
internal sealed partial class Class_u0_StructsBall
{
    internal long Field_x;
    internal Class_u0_StructsBall(long Local_x_0)
    {
        this.Field_x = Local_x_0;
    }
    internal void Call_up()
    {
        this.Field_x = checked(this.Field_x + 1L);
        return;
    }
    internal long Call_twice()
    {
        return checked(this.Field_x * 2L);
    }
    private long Call_one()
    {
        return 1L;
    }
    internal long Call_odd()
    {
        return checked(this.Call_twice() + this.Call_one());
    }
}
internal sealed partial class Class_u0_StructsJob
{
    internal Enum_u0_StructsKind Field_kind;
    internal readonly string Field_name;
    internal bool Field_done;
    internal Class_u0_StructsJob(Enum_u0_StructsKind Local_kind, string Local_name, bool Local_done)
    {
        this.Field_kind = Local_kind;
        this.Field_name = Local_name;
        this.Field_done = Local_done;
    }
}
internal sealed partial class Class_u0_ReceiversBall
{
    internal Class_u0_ReceiversBall(Columns_u0_ReceiversBall store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
    }
    internal void AddTo(Columns_u0_ReceiversBall store) => store.Add(this.Field_x);
    internal void PutInto(Columns_u0_ReceiversBall store, int at)
    {
        store.Column_x[at] = this.Field_x;
    }
}
internal readonly partial struct Class_row_of_u0_ReceiversBall(Columns_u0_ReceiversBall store, int at)
{
    private readonly Columns_u0_ReceiversBall store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal Class_u0_ReceiversBall Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_ReceiversBall
{
    private int count;
    internal long[] Column_x = [];
    internal Columns_u0_ReceiversBall() { }
    internal Columns_u0_ReceiversBall(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_ReceiversBall At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
    }
    internal void Add(Class_u0_ReceiversBall row) => row.AddTo(this);
    internal void Add(long Local_x)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_ReceiversBall row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_ReceiversBall store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_ReceiversBall Current => new(store, at);
    }
}
internal sealed partial class Class_u0_Particle
{
    internal Class_u0_Particle(Columns_u0_Particle store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
        this.Field_v = store.Column_v[at];
        this.Field_id = store.Column_id[at];
    }
    internal void AddTo(Columns_u0_Particle store) => store.Add(this.Field_x, this.Field_v, this.Field_id);
    internal void PutInto(Columns_u0_Particle store, int at)
    {
        store.Column_x[at] = this.Field_x;
        store.Column_v[at] = this.Field_v;
        store.Column_id[at] = this.Field_id;
    }
}
internal readonly partial struct Class_row_of_u0_Particle(Columns_u0_Particle store, int at)
{
    private readonly Columns_u0_Particle store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal long Field_v => store.Column_v[at];
    internal void Set_v(long value) => store.Column_v[at] = value;
    internal long Field_id => store.Column_id[at];
    internal Class_u0_Particle Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_Particle
{
    private int count;
    internal long[] Column_x = [];
    internal long[] Column_v = [];
    internal long[] Column_id = [];
    internal Columns_u0_Particle() { }
    internal Columns_u0_Particle(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_Particle At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
        Array.Resize(ref Column_v, length);
        Array.Resize(ref Column_id, length);
    }
    internal void Add(Class_u0_Particle row) => row.AddTo(this);
    internal void Add(long Local_x, long Local_v, long Local_id)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        Column_v[at] = Local_v;
        Column_id[at] = Local_id;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_Particle row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        Column_v[at] = Column_v[last];
        Column_id[at] = Column_id[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_Particle store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_Particle Current => new(store, at);
    }
}
internal sealed partial class Class_u0_Point
{
    internal Class_u0_Point(Columns_u0_Point store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
        this.Field_y = store.Column_y[at];
    }
    internal void AddTo(Columns_u0_Point store) => store.Add(this.Field_x, this.Field_y);
    internal void PutInto(Columns_u0_Point store, int at)
    {
        store.Column_x[at] = this.Field_x;
        store.Column_y[at] = this.Field_y;
    }
}
internal readonly partial struct Class_row_of_u0_Point(Columns_u0_Point store, int at)
{
    private readonly Columns_u0_Point store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal long Field_y => store.Column_y[at];
    internal void Set_y(long value) => store.Column_y[at] = value;
    internal Class_u0_Point Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_Point
{
    private int count;
    internal long[] Column_x = [];
    internal long[] Column_y = [];
    internal Columns_u0_Point() { }
    internal Columns_u0_Point(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_Point At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
        Array.Resize(ref Column_y, length);
    }
    internal void Add(Class_u0_Point row) => row.AddTo(this);
    internal void Add(long Local_x, long Local_y)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        Column_y[at] = Local_y;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_Point row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        Column_y[at] = Column_y[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_Point store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_Point Current => new(store, at);
    }
}
internal static partial class NominalProgram
{
    public static long Run() => Call_u0_main();
    internal static long Call_u0_methods()
    {
        Columns_u0_Particle Local_ps_0 = new Columns_u0_Particle();
        Local_ps_0.Add(new Class_u0_Particle(1L, 2L, 7L));
        Local_ps_0.Add(new Class_u0_Particle(10L, 3L, 8L));
        Local_ps_0.At(0L).Call_step(5L);
        Local_ps_0.At(1L).Call_step(1L);
        return checked(checked(checked(checked(Local_ps_0.At(0L).Field_x * 10000L) + checked(Local_ps_0.At(1L).Field_x * 100L)) + Local_ps_0.At(1L).Call_twice()) + Local_ps_0.At(0L).Field_id);
    }
    internal static long Call_u0_loops()
    {
        Columns_u0_Particle Local_ps_0 = new Columns_u0_Particle();
        for (long Local_i_1 = 0L; (Local_i_1 < 5L); Local_i_1 = checked(Local_i_1 + 1L))
        {
            Local_ps_0.Add(new Class_u0_Particle(Local_i_1, checked(Local_i_1 + 1L), Local_i_1));
        }
        foreach (Class_row_of_u0_Particle Local_p_2 in Local_ps_0.Entries)
        {
            if (((Local_p_2.Field_id == 3L)))
            {
                continue;
            }
            Local_p_2.Call_step(10L);
        }
        long Local_sum_3 = 0L;
        foreach (Class_row_of_u0_Particle Local_p_4 in Local_ps_0.Entries)
        {
            Local_sum_3 = checked(Local_sum_3 + Local_p_4.Field_x);
            if (((Local_p_4.Field_id == 3L)))
            {
                break;
            }
        }
        foreach (Class_row_of_u0_Particle Local_p_5 in Local_ps_0.Entries)
        {
            Local_p_5.Set_x(checked(Local_p_5.Field_x + 1L));
        }
        return checked(checked(Local_sum_3 * 1000L) + Local_ps_0.At(4L).Field_x);
    }
    internal static long Call_u0_functions_speed(Class_u0_Particle Local_p_0)
    {
        return Local_p_0.Field_v;
    }
    internal static long Call_u0_functions_gap(Class_u0_Particle Local_a_0, long Local_scale_1, Class_u0_Particle Local_b_2)
    {
        return checked((checked(Local_b_2.Field_x - Local_a_0.Field_x)) * Local_scale_1);
    }
    internal static void Call_u0_functions_push(Class_u0_Particle Local_p_0, long Local_by_1)
    {
        Local_p_0.Field_x = checked(Local_p_0.Field_x + Local_by_1);
        Local_p_0.Call_step(1L);
        return;
    }
    internal static long Call_u0_functions()
    {
        Columns_u0_Particle Local_ps_0 = new Columns_u0_Particle();
        Local_ps_0.Add(new Class_u0_Particle(1L, 2L, 7L));
        Local_ps_0.Add(new Class_u0_Particle(10L, 3L, 8L));
        Class_u0_Particle Local_lone_1 = new Class_u0_Particle(100L, 9L, 1L);
        NominalProgram.Call_u0_functions_push(Local_ps_0.At(1L), 5L);
        long Local_named_2 = NominalProgram.Call_u0_functions_gap(Local_b_2: Local_ps_0.At(1L), Local_a_0: Local_ps_0.At(0L), Local_scale_1: 2L);
        return checked(checked(checked(checked(NominalProgram.Call_u0_functions_speed(Local_ps_0.At(1L)) * 1000000L) + checked(NominalProgram.Call_u0_functions_gap(Local_ps_0.At(0L), 1L, Local_lone_1) * 1000L)) + checked(Local_named_2 * 10L)) + NominalProgram.Call_u0_functions_speed(Local_lone_1));
    }
    internal static long Call_u0_positional()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(new Class_u0_Point(Local_y: 2L, Local_x: 1L));
        Local_ps_0.Add(3L, 4L);
        Local_ps_0.At(0L).Set_x(9L);
        Local_ps_0.Put(1L, new Class_u0_Point(5L, 6L));
        Local_ps_0.Put(0L, new Class_u0_Point(Local_ps_0.At(0L).Field_x, 7L));
        Local_ps_0.At(1L).Set_y(checked(Local_ps_0.At(1L).Field_y + 1L));
        return checked(checked(checked(checked(Local_ps_0.At(0L).Field_x * 1000L) + checked(Local_ps_0.At(0L).Field_y * 100L)) + checked(Local_ps_0.At(1L).Field_x * 10L)) + Local_ps_0.At(1L).Field_y);
    }
    internal static long Call_u0_outside_methods()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point(4L);
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.Add(3L, 4L);
        foreach (Class_row_of_u0_Point Local_p_1 in Local_ps_0.Entries)
        {
            Local_p_1.Call_shift(10L);
        }
        return checked(checked(Local_ps_0.At(0L).Call_total() * 1000L) + checked(Local_ps_0.At(1L).Call_total() * 2L));
    }
    internal static long Call_u0_ordinary_array()
    {
        GuestArray<Class_u0_OrdinaryArrayCell> Local_cells_0 = new GuestArray<Class_u0_OrdinaryArrayCell>();
        Local_cells_0.Add(new Class_u0_OrdinaryArrayCell(1L, "ab", true));
        Local_cells_0.Add(new Class_u0_OrdinaryArrayCell(2L, "cdef", false));
        foreach (Class_u0_OrdinaryArrayCell Local_c_1 in Local_cells_0.Entries)
        {
            Local_c_1.Call_grow(5L);
        }
        long Local_sum_2 = 0L;
        foreach (Class_u0_OrdinaryArrayCell Local_c_3 in Local_cells_0.Entries)
        {
            Local_sum_2 = checked(checked(checked(Local_sum_2 * 100L) + checked(Local_c_3.Field_n * 10L)) + GuestText.Length(Local_c_3.Field_name));
        }
        return checked(checked(Local_sum_2 * 10L) + Local_cells_0.Size);
    }
    internal static long Call_u0_ordinary_columns()
    {
        Columns_u0_OrdinaryColumnsCell Local_cells_0 = new Columns_u0_OrdinaryColumnsCell();
        Local_cells_0.Add(new Class_u0_OrdinaryColumnsCell(1L, "ab", true));
        Local_cells_0.Add(new Class_u0_OrdinaryColumnsCell(2L, "cdef", false));
        foreach (Class_row_of_u0_OrdinaryColumnsCell Local_c_1 in Local_cells_0.Entries)
        {
            Local_c_1.Call_grow(5L);
        }
        long Local_sum_2 = 0L;
        foreach (Class_row_of_u0_OrdinaryColumnsCell Local_c_3 in Local_cells_0.Entries)
        {
            Local_sum_2 = checked(checked(checked(Local_sum_2 * 100L) + checked(Local_c_3.Field_n * 10L)) + GuestText.Length(Local_c_3.Field_name));
        }
        return checked(checked(Local_sum_2 * 10L) + Local_cells_0.Size);
    }
    internal static long Call_u0_snapshots()
    {
        Columns_u0_Particle Local_ps_0 = new Columns_u0_Particle();
        Local_ps_0.Add(new Class_u0_Particle(1L, 2L, 7L));
        Class_u0_Particle Local_a_1 = Local_ps_0.At(0L).Snapshot();
        Class_u0_Particle Local_b_2 = Local_ps_0.At(0L).Snapshot();
        Local_a_1.Call_step(100L);
        Local_ps_0.At(0L).Call_step(1L);
        GuestArray<long> Local_whole_3 = new GuestArray<long>();
        Local_whole_3.Add(Local_b_2.Field_x);
        Local_ps_0.Add(OwnedMove.Take(ref Local_a_1));
        return checked(checked(checked(Local_ps_0.At(1L).Field_x * 100L) + checked(Local_ps_0.At(0L).Field_x * 10L)) + Local_whole_3.Get(0L));
    }
    internal static long Call_u0_erase_swap()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 10L);
        Local_ps_0.Add(2L, 20L);
        Local_ps_0.Add(3L, 30L);
        Local_ps_0.EraseSwap(0L);
        long Local_n_1 = Local_ps_0.Size;
        Local_ps_0.Add(4L, 40L);
        Local_ps_0.EraseSwap(2L);
        return checked(checked(checked(checked(checked(Local_n_1 * 100000L) + checked(Local_ps_0.At(0L).Field_x * 10000L)) + checked(Local_ps_0.At(0L).Field_y * 100L)) + Local_ps_0.At(1L).Field_y) + Local_ps_0.Size);
    }
    internal static long Call_u0_growing_grow(Columns_u0_Particle Local_ps_0, long Local_by_1)
    {
        long Local_before_2 = Local_ps_0.At(0L).Field_x;
        Local_ps_0.At(0L).Set_x(checked(Local_before_2 + 1L));
        for (long Local_i_3 = 0L; (Local_i_3 < Local_by_1); Local_i_3 = checked(Local_i_3 + 1L))
        {
            long Local_x_4 = Local_ps_0.At(0L).Field_x;
            long Local_last_5 = Local_ps_0.Size;
            Local_ps_0.Add(new Class_u0_Particle(Local_x_4, 1L, Local_last_5));
            Local_ps_0.At(Local_last_5).Call_step(Local_x_4);
            Local_ps_0.At(0L).Set_x(checked(Local_ps_0.At(0L).Field_x + 1L));
        }
        return checked(checked(checked(Local_before_2 * 10000L) + checked(Local_ps_0.At(0L).Field_x * 100L)) + Local_ps_0.Size);
    }
    internal static long Call_u0_growing()
    {
        Columns_u0_Particle Local_ps_0 = new Columns_u0_Particle();
        Local_ps_0.Add(new Class_u0_Particle(3L, 2L, 0L));
        Local_ps_0.At(0L).Call_step(1L);
        long Local_seen_1 = NominalProgram.Call_u0_growing_grow(Local_ps_0, 9L);
        long Local_sum_2 = 0L;
        foreach (Class_row_of_u0_Particle Local_p_3 in Local_ps_0.Entries)
        {
            Local_sum_2 = checked(Local_sum_2 + Local_p_3.Field_x);
        }
        return checked(checked(checked(Local_seen_1 * 1000L) + Local_sum_2) + Local_ps_0.At(9L).Field_id);
    }
    internal static long Call_u0_receivers()
    {
        Class_u0_ReceiversWorld Local_w_0 = new Class_u0_ReceiversWorld();
        Local_w_0.Call_add(1L);
        Local_w_0.Call_add(2L);
        Local_w_0.Call_tick();
        return Local_w_0.Call_sum();
    }
    internal static long Call_u0_generics()
    {
        Columns_u0_GenericsPair_of_int_bool Local_ints_0 = new Columns_u0_GenericsPair_of_int_bool();
        Columns_u0_GenericsPair_of_bool_int Local_flags_1 = new Columns_u0_GenericsPair_of_bool_int();
        for (long Local_i_2 = 0L; (Local_i_2 < 4L); Local_i_2 = checked(Local_i_2 + 1L))
        {
            Local_ints_0.Add(new Class_u0_GenericsPair_of_int_bool(Local_i_2, (Local_i_2 > 1L)));
            Local_flags_1.Add(new Class_u0_GenericsPair_of_bool_int((Local_i_2 == 3L), checked(Local_i_2 * 10L)));
        }
        foreach (Class_row_of_u0_GenericsPair_of_int_bool Local_p_3 in Local_ints_0.Entries)
        {
            if ((Local_p_3.Field_second))
            {
                long Local_next_4 = checked(Local_p_3.Field_first + 100L);
                Local_p_3.Call_replace(Local_next_4);
            }
        }
        long Local_sum_5 = 0L;
        foreach (Class_row_of_u0_GenericsPair_of_int_bool Local_p_6 in Local_ints_0.Entries)
        {
            Local_sum_5 = checked(Local_sum_5 + Local_p_6.Field_first);
        }
        foreach (Class_row_of_u0_GenericsPair_of_bool_int Local_p_7 in Local_flags_1.Entries)
        {
            if ((Local_p_7.Field_first))
            {
                Local_sum_5 = checked(Local_sum_5 + checked(Local_p_7.Field_second * 1000L));
            }
        }
        return checked(Local_sum_5 + checked(Local_ints_0.At(1L).Call_get() * 100000L));
    }
    internal static long Call_u0_order_sum(Class_u0_Point Local_p_0, long Local_k_1)
    {
        return checked(checked(Local_p_0.Field_x + Local_p_0.Field_y) + Local_k_1);
    }
    internal static long Call_u0_order()
    {
        Class_u0_OrderLog Local_log_0 = new Class_u0_OrderLog();
        Columns_u0_Point Local_ps_1 = new Columns_u0_Point();
        Local_ps_1.Add(new Class_u0_Point(Local_y: Local_log_0.Call_next(1L), Local_x: Local_log_0.Call_next(2L)));
        Local_ps_1.Add(Local_log_0.Call_next(3L), Local_log_0.Call_next(4L));
        Local_ps_1.At(Local_log_0.Call_next(1L)).Set_x(Local_log_0.Call_next(5L));
        long Local_s_2 = NominalProgram.Call_u0_order_sum(Local_ps_1.At(Local_log_0.Call_next(0L)), Local_log_0.Call_next(6L));
        return checked(checked(checked(Local_log_0.Field_n * 100L) + checked(Local_s_2 * 10L)) + Local_ps_1.At(1L).Field_x);
    }
    internal static long Call_u0_constructor_uses_self()
    {
        Columns_u0_ConstructorUsesSelfNode Local_ns_0 = new Columns_u0_ConstructorUsesSelfNode();
        Local_ns_0.Add(new Class_u0_ConstructorUsesSelfNode(5L));
        Local_ns_0.Add(new Class_u0_ConstructorUsesSelfNode(Local_ns_0.At(0L).Field_a));
        return checked(checked(checked(Local_ns_0.At(0L).Field_a * 1000L) + checked(Local_ns_0.At(1L).Field_a * 10L)) + Local_ns_0.At(1L).Field_b);
    }
    internal static long Call_u0_fields_and_parameters_total(Columns_u0_Particle Local_ps_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        long Local_sum_1 = 0L;
        foreach (Class_row_of_u0_Particle Local_p_2 in Local_ps_0.Entries)
        {
            Local_sum_1 = checked(Local_sum_1 + Local_p_2.Field_x);
        }
        return Local_sum_1;
    }
    internal static void Call_u0_fields_and_parameters_fill(Columns_u0_Particle Local_ps_0)
    {
        Local_ps_0.Add(new Class_u0_Particle(4L, 0L, 0L));
        return;
    }
    internal static long Call_u0_fields_and_parameters()
    {
        Class_u0_FieldsAndParametersWorld Local_world_0 = new Class_u0_FieldsAndParametersWorld();
        Local_world_0.Call_add(1L, 2L);
        Local_world_0.Call_add(3L, 4L);
        Local_world_0.Call_tick(10L);
        Columns_u0_Particle Local_own_1 = new Columns_u0_Particle();
        NominalProgram.Call_u0_fields_and_parameters_fill(Local_own_1);
        NominalProgram.Call_u0_fields_and_parameters_fill(Local_own_1);
        return checked(checked(Local_world_0.Call_sum() * 100L) + NominalProgram.Call_u0_fields_and_parameters_total(Local_own_1));
    }
    internal static long Call_u0_enums()
    {
        Columns_u0_EnumsJob Local_jobs_0 = new Columns_u0_EnumsJob();
        Local_jobs_0.Add(new Class_u0_EnumsJob(new Enum_u0_EnumsKind(0L), 4L));
        Local_jobs_0.Add(new Class_u0_EnumsJob(new Enum_u0_EnumsKind(1L), 5L));
        Local_jobs_0.At(0L).Set_kind(new Enum_u0_EnumsKind(1L));
        long Local_busy_1 = 0L;
        foreach (Class_row_of_u0_EnumsJob Local_j_2 in Local_jobs_0.Entries)
        {
            if (((Local_j_2.Field_kind == new Enum_u0_EnumsKind(1L))))
            {
                Local_busy_1 = checked(Local_busy_1 + Local_j_2.Call_size_of());
            }
        }
        return Local_busy_1;
    }
    internal static long Call_u0_accepts_ownership_bump(Class_u0_Point Local_p_0)
    {
        Local_p_0.Field_x = checked(Local_p_0.Field_x + 10L);
        return Local_p_0.Field_x;
    }
    internal static long Call_u0_accepts_ownership_grow(Columns_u0_Point Local_all_0)
    {
        Local_all_0.Add(7L, 8L);
        return Local_all_0.Size;
    }
    internal static long Call_u0_accepts_ownership()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        long Local_a_1 = NominalProgram.Call_u0_accepts_ownership_bump(Local_ps_0.At(0L));
        long Local_b_2 = NominalProgram.Call_u0_accepts_ownership_bump(new Class_u0_Point(3L, 4L));
        long Local_c_3 = NominalProgram.Call_u0_accepts_ownership_grow(Local_ps_0);
        return checked(checked(checked(checked(checked(checked(Local_a_1 * 10000L) + checked(Local_b_2 * 100L)) + checked(Local_c_3 * 10L)) + Local_ps_0.At(1L).Field_x) - Local_ps_0.At(0L).Field_x) + 11L);
    }
    internal static long Call_u0_recursion_down(Columns_u0_Point Local_ps_0, long Local_i_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        if (((Local_i_1 < 0L)))
        {
            return 0L;
        }
        return checked(Local_ps_0.At(Local_i_1).Field_y + NominalProgram.Call_u0_recursion_down(Local_ps_0, checked(Local_i_1 - 1L)));
    }
    internal static long Call_u0_recursion_climb(Class_u0_Point Local_p_0, Columns_u0_Point Local_all_1, long Local_i_2)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        if (((Local_i_2 == Local_all_1.Size)))
        {
            return Local_p_0.Field_x;
        }
        return checked(checked(Local_all_1.At(Local_i_2).Field_x * Local_p_0.Field_y) + NominalProgram.Call_u0_recursion_climb(Local_all_1.At(Local_i_2), Local_all_1, checked(Local_i_2 + 1L)));
    }
    internal static long Call_u0_recursion_mix(long Local_a_0, Class_u0_Point Local_p_1, Columns_u0_Point Local_all_2, Class_u0_Point Local_q_3)
    {
        return checked(checked(checked(checked(Local_a_0 * 1000L) + checked(Local_p_1.Field_x * 100L)) + checked(Local_all_2.At(1L).Field_y * 10L)) + Local_q_3.Field_y);
    }
    internal static Columns_u0_Point Call_u0_recursion_made(long Local_n_0)
    {
        Columns_u0_Point Local_ps_1 = new Columns_u0_Point();
        Local_ps_1.Add(Local_n_0, checked(Local_n_0 + 1L));
        return OwnedMove.Take(ref Local_ps_1);
    }
    internal static long Call_u0_recursion_first(Columns_u0_Point Local_ps_0)
    {
        return checked(checked(Local_ps_0.At(0L).Field_x * 10L) + Local_ps_0.At(0L).Field_y);
    }
    internal static long Call_u0_recursion()
    {
        Class_u0_RecursionGrid Local_grid_0 = new Class_u0_RecursionGrid();
        Local_grid_0.Call_fill(4L);
        Columns_u0_Point Local_ps_1 = new Columns_u0_Point();
        Local_ps_1.Add(1L, 2L);
        Local_ps_1.Add(3L, 4L);
        long Local_named_2 = NominalProgram.Call_u0_recursion_mix(Local_q_3: Local_ps_1.At(1L), Local_all_2: Local_ps_1, Local_a_0: 1L, Local_p_1: Local_ps_1.At(0L));
        long Local_climbed_3 = NominalProgram.Call_u0_recursion_climb(Local_ps_1.At(0L), Local_ps_1, 0L);
        Columns_u0_Point Local_held_4 = NominalProgram.Call_u0_recursion_made(5L);
        long Local_again_5 = 0L;
        for (long Local_i_6 = 0L; (Local_i_6 < 3L); Local_i_6 = checked(Local_i_6 + 1L))
        {
            Columns_u0_Point Local_turn_7 = NominalProgram.Call_u0_recursion_made(Local_i_6);
            Local_again_5 = checked(checked(Local_again_5 * 10L) + Local_turn_7.At(0L).Field_y);
        }
        Class_u0_RecursionTotal Local_any_8 = new Class_u0_RecursionGrid();
        return checked(checked(checked(checked(checked(checked(Local_named_2 * 100000000L) + checked(Local_grid_0.Call_total(3L) * 1000000L)) + checked(Local_climbed_3 * 10000L)) + checked(NominalProgram.Call_u0_recursion_first(Local_held_4) * 100L)) + Local_again_5) + Local_any_8.Call_total(checked(0L - 1L)));
    }
    internal static long Call_u0_index_loops_cross(Columns_u0_Point Local_a_0, Columns_u0_Point Local_b_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        long Local_sum_2 = 0L;
        for (long Local_i_3 = 0L; (Local_i_3 < Local_a_0.Size); Local_i_3 = checked(Local_i_3 + 1L))
        {
            for (long Local_j_4 = 0L; (Local_j_4 < Local_b_1.Size); Local_j_4 = checked(Local_j_4 + 1L))
            {
                Local_sum_2 = checked(Local_sum_2 + checked(Local_a_0.At(Local_i_3).Field_x * Local_b_1.At(Local_j_4).Field_y));
            }
        }
        return Local_sum_2;
    }
    internal static long Call_u0_index_loops()
    {
        Class_u0_IndexLoopsTwo Local_pair_0 = new Class_u0_IndexLoopsTwo();
        Local_pair_0.Call_fill(3L);
        Local_pair_0.Call_mix();
        Columns_u0_Point Local_ps_1 = new Columns_u0_Point();
        Local_ps_1.Add(5L, 6L);
        for (long Local_i_2 = 0L; (Local_i_2 < Local_ps_1.Size); Local_i_2 = checked(Local_i_2 + 1L))
        {
            if (((Local_ps_1.Size < 4L)))
            {
                Local_ps_1.Add(checked(Local_ps_1.At(Local_i_2).Field_x + 1L), Local_i_2);
            }
            Local_ps_1.At(Local_i_2).Set_y(checked(Local_ps_1.At(Local_i_2).Field_y + Local_ps_1.Size));
        }
        long Local_total_3 = 0L;
        for (long Local_turn_4 = 0L; (Local_turn_4 < 2L); Local_turn_4 = checked(Local_turn_4 + 1L))
        {
            Columns_u0_Point Local_fresh_5 = new Columns_u0_Point();
            Local_fresh_5.Add(Local_turn_4, 7L);
            for (long Local_i_6 = 0L; (Local_i_6 < Local_fresh_5.Size); Local_i_6 = checked(Local_i_6 + 1L))
            {
                Local_total_3 = checked(checked(checked(Local_total_3 * 10L) + Local_fresh_5.At(Local_i_6).Field_x) + Local_fresh_5.At(Local_i_6).Field_y);
            }
        }
        return checked(checked(checked(checked(Local_pair_0.Call_sum() * 1000000L) + checked(Local_ps_1.At(3L).Field_x * 10000L)) + checked(Local_ps_1.At(3L).Field_y * 100L)) + Local_total_3);
    }
    internal static long Call_u0_local_row()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.Add(10L, 20L);
        long Local_t_1 = 0L;
        if (((Local_ps_0.Size == 2L)))
        {
            Class_row_of_u0_Point Local_p_2 = Local_ps_0.At(1L);
            Local_p_2.Call_shift(2L);
            Local_t_1 = checked(Local_p_2.Field_x * 100L);
        }
        Local_ps_0.At(0L).Set_x(checked(Local_ps_0.At(0L).Field_x + 2L));
        return checked(Local_t_1 + Local_ps_0.At(0L).Field_x);
    }
    internal static long Call_u0_inferred_generic()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        return NominalProgram.Call_u0_inferred_generic_same_of_u0_5f_Point(Local_ps_0.At(0L), 7L);
    }
    internal static long Call_u0_missing1()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        return Local_ps_0.At(1L).Field_x;
    }
    internal static long Call_u0_missing2()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        return Local_ps_0.At(checked(0L - 1L)).Field_x;
    }
    internal static long Call_u0_missing3()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.At(1L).Set_x(4L);
        return 0L;
    }
    internal static long Call_u0_missing4()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.EraseSwap(1L);
        return 0L;
    }
    internal static long Call_u0_missing5()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.Put(1L, new Class_u0_Point(1L, 2L));
        return 0L;
    }
    internal static long Call_u0_missing6()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Class_row_of_u0_Point Local_p_1 = Local_ps_0.At(1L);
        return 0L;
    }
    internal static long Call_u0_missing7()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Class_u0_Point Local_p_1 = Local_ps_0.At(1L).Snapshot();
        return 0L;
    }
    internal static void Call_u0_missing8_touch(Class_u0_Point Local_p_0)
    {
        return;
    }
    internal static long Call_u0_missing8()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        NominalProgram.Call_u0_missing8_touch(Local_ps_0.At(1L));
        return 0L;
    }
    internal static long Call_u0_missing9()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.EraseSwap(0L);
        return Local_ps_0.At(0L).Field_x;
    }
    internal static long Call_u0_missing10()
    {
        Columns_u0_Point Local_ps_0 = new Columns_u0_Point();
        Local_ps_0.Add(1L, 2L);
        long Local_n_1 = checked(0L - Local_ps_0.Size);
        Columns_u0_Point Local_q_2 = new Columns_u0_Point(Local_n_1);
        return 0L;
    }
    internal static long Call_u0_lambdas_on(Class_u0_LambdasPoint Local_p_0, Func<long, long> Local_f_1)
    {
        return Local_f_1(Local_p_0.Field_x);
    }
    internal static void Call_u0_lambdas_move(Class_u0_LambdasPoint Local_p_0, Func<long, long> Local_f_1)
    {
        Local_p_0.Field_y = Local_f_1(Local_p_0.Field_y);
        return;
    }
    internal static long Call_u0_lambdas()
    {
        Columns_u0_LambdasPoint Local_ps_0 = new Columns_u0_LambdasPoint();
        Local_ps_0.Add(new Class_u0_LambdasPoint(3L, 4L));
        Class_u0_LambdasPoint Local_q_1 = new Class_u0_LambdasPoint(3L, 4L);
        if ((((Local_ps_0.At(0L).Call_apply(((Func<long, long>)((long Local_n_2) => checked(Local_n_2 * 2L)))) != 14L) || (Local_ps_0.At(0L).Call_scaled(10L) != 43L))))
        {
            return 1L;
        }
        if ((((Local_ps_0.At(0L).Call_counted() != 9L) || (Local_q_1.Call_counted() != 9L))))
        {
            return 2L;
        }
        Local_ps_0.At(0L).Call_change(((Func<long, long>)((long Local_n_3) => checked(Local_n_3 * 10L))));
        NominalProgram.Call_u0_lambdas_move(Local_ps_0.At(0L), ((Func<long, long>)((long Local_n_4) => checked(Local_n_4 + 20L))));
        return checked(checked(NominalProgram.Call_u0_lambdas_on(Local_ps_0.At(0L), ((Func<long, long>)((long Local_n_5) => checked(Local_n_5 + 1L)))) * 100L) + Local_ps_0.At(0L).Field_y);
    }
    internal static long Call_u0_main()
    {
        return NominalProgram.Call_u0_methods();
    }
    internal static long Call_u0_struct_literals()
    {
        Columns_u0_StructsPoint Local_ps_0 = new Columns_u0_StructsPoint();
        Local_ps_0.Add(new Class_u0_StructsPoint(Local_y: 2L, Local_x: 1L));
        Local_ps_0.Add(3L, 4L);
        Local_ps_0.At(0L).Set_x(9L);
        Local_ps_0.Put(1L, new Class_u0_StructsPoint(Local_x: 5L, Local_y: 6L));
        Local_ps_0.Put(0L, new Class_u0_StructsPoint(Local_x: Local_ps_0.At(0L).Field_x, Local_y: 7L));
        Local_ps_0.At(1L).Set_y(checked(Local_ps_0.At(1L).Field_y + 1L));
        return checked(checked(checked(checked(Local_ps_0.At(0L).Field_x * 1000L) + checked(Local_ps_0.At(0L).Field_y * 100L)) + checked(Local_ps_0.At(1L).Field_x * 10L)) + Local_ps_0.At(1L).Field_y);
    }
    internal static long Call_u0_impl_on_rows()
    {
        Columns_u0_StructsPoint Local_ps_0 = new Columns_u0_StructsPoint(4L);
        Local_ps_0.Add(1L, 2L);
        Local_ps_0.Add(3L, 4L);
        foreach (Class_row_of_u0_StructsPoint Local_p_1 in Local_ps_0.Entries)
        {
            Local_p_1.Call_shift(10L);
        }
        return checked(checked(Local_ps_0.At(0L).Call_total() * 1000L) + Local_ps_0.At(1L).Call_scaled(2L));
    }
    internal static long Call_u0_structs_sum(Class_u0_StructsPlain Local_p_0)
    {
        return checked(Local_p_0.Field_x + Local_p_0.Field_y);
    }
    internal static long Call_u0_plain_struct()
    {
        Class_u0_StructsPlain Local_p_0 = new Class_u0_StructsPlain(Local_y: 20L, Local_x: 5L);
        Local_p_0.Call_up();
        Local_p_0.Field_y = checked(Local_p_0.Field_y + 1L);
        Class_u0_StructsPlain Local_q_1 = OwnedMove.Take(ref Local_p_0);
        return checked(NominalProgram.Call_u0_structs_sum(Local_q_1) + 100L);
    }
    internal static long Call_u0_struct_field_order()
    {
        Class_u0_StructsLog Local_log_0 = new Class_u0_StructsLog();
        Class_u0_StructsPlain Local_p_1 = new Class_u0_StructsPlain(Local_y: Local_log_0.Call_next(), Local_x: Local_log_0.Call_next());
        return checked(checked(Local_p_1.Field_y * 10L) + Local_p_1.Field_x);
    }
    internal static long Call_u0_nested_structs()
    {
        Class_u0_StructsNamed Local_a_0 = new Class_u0_StructsNamed(Local_x: 4L, Local_name: "a");
        Class_u0_StructsLine Local_l_1 = new Class_u0_StructsLine(Local_b: new Class_u0_StructsNamed(Local_x: 5L, Local_name: "b"), Local_a: OwnedMove.Take(ref Local_a_0));
        return checked(checked(Local_l_1.Field_a.Field_x * 10L) + Local_l_1.Field_b.Field_x);
    }
    internal static long Call_u0_structs_measure(Class_u0_StructsSized Local_s_0)
    {
        return Local_s_0.Call_area();
    }
    internal static long Call_u0_struct_interface()
    {
        Class_u0_StructsBox Local_b_0 = new Class_u0_StructsBox(Local_w: 5L, Local_h: 6L);
        return checked(NominalProgram.Call_u0_structs_measure(Local_b_0) + Local_b_0.Call_pick_of_int(1L, 2L));
    }
    internal static long Call_u0_generic_impl()
    {
        Columns_u0_GenericsPair_of_int_bool Local_ps_0 = new Columns_u0_GenericsPair_of_int_bool();
        Local_ps_0.Add(new Class_u0_GenericsPair_of_int_bool(6L, true));
        return Local_ps_0.At(0L).Call_first_twice(1L);
    }
    internal static long Call_u0_several_blocks()
    {
        Columns_u0_StructsBall Local_b_0 = new Columns_u0_StructsBall();
        Local_b_0.Add(new Class_u0_StructsBall(15L));
        foreach (Class_row_of_u0_StructsBall Local_x_1 in Local_b_0.Entries)
        {
            Local_x_1.Call_up();
        }
        return Local_b_0.At(0L).Call_odd();
    }
    internal static long Call_u0_struct_columns()
    {
        Columns_u0_StructsJob Local_js_0 = new Columns_u0_StructsJob();
        Local_js_0.Add(new Class_u0_StructsJob(Local_kind: new Enum_u0_StructsKind(1L), Local_name: "ab", Local_done: false));
        Local_js_0.Add(new Enum_u0_StructsKind(0L), "c", true);
        Local_js_0.At(1L).Set_done(false);
        Local_js_0.At(0L).Set_done(true);
        Class_u0_StructsJob Local_k_1 = Local_js_0.At(0L).Snapshot();
        return checked(checked(checked((((Local_k_1.Field_kind == new Enum_u0_StructsKind(1L)) ? 1000L : 0L)) + ((Local_k_1.Field_done ? 100L : 0L))) + ((Local_js_0.At(1L).Field_done ? 50L : 0L))) + (((Local_k_1.Field_name == "ab") ? 3L : 0L)));
    }
    internal static long Call_u0_name_impl()
    {
        long Local_impl_0 = 3L;
        return Local_impl_0;
    }
}
internal sealed partial class Class_u0_OrdinaryColumnsCell
{
    internal Class_u0_OrdinaryColumnsCell(Columns_u0_OrdinaryColumnsCell store, int at, byte _)
    {
        this.Field_n = store.Column_n[at];
        this.Field_name = store.Column_name[at];
        this.Field_live = store.Column_live[at];
    }
    internal void AddTo(Columns_u0_OrdinaryColumnsCell store) => store.Add(this.Field_n, this.Field_name, this.Field_live);
    internal void PutInto(Columns_u0_OrdinaryColumnsCell store, int at)
    {
        store.Column_n[at] = this.Field_n;
        store.Column_name[at] = this.Field_name;
        store.Column_live[at] = this.Field_live;
    }
}
internal readonly partial struct Class_row_of_u0_OrdinaryColumnsCell(Columns_u0_OrdinaryColumnsCell store, int at)
{
    private readonly Columns_u0_OrdinaryColumnsCell store = store;
    private readonly int at = at;
    internal long Field_n => store.Column_n[at];
    internal void Set_n(long value) => store.Column_n[at] = value;
    internal string Field_name => store.Column_name[at];
    internal bool Field_live => store.Column_live[at];
    internal Class_u0_OrdinaryColumnsCell Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_OrdinaryColumnsCell
{
    private int count;
    internal long[] Column_n = [];
    internal string[] Column_name = [];
    internal bool[] Column_live = [];
    internal Columns_u0_OrdinaryColumnsCell() { }
    internal Columns_u0_OrdinaryColumnsCell(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_OrdinaryColumnsCell At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_n, length);
        Array.Resize(ref Column_name, length);
        Array.Resize(ref Column_live, length);
    }
    internal void Add(Class_u0_OrdinaryColumnsCell row) => row.AddTo(this);
    internal void Add(long Local_n, string Local_name, bool Local_live)
    {
        int at = count;
        if (at == Column_n.Length) Grow();
        Column_n[at] = Local_n;
        Column_name[at] = Local_name;
        Column_live[at] = Local_live;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_OrdinaryColumnsCell row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_n[at] = Column_n[last];
        Column_name[at] = Column_name[last];
        Column_live[at] = Column_live[last];
        Column_name[last] = null!;
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_OrdinaryColumnsCell store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_OrdinaryColumnsCell Current => new(store, at);
    }
}
internal sealed partial class Class_u0_GenericsPair_of_int_bool
{
    internal long Field_first;
    internal bool Field_second;
    internal Class_u0_GenericsPair_of_int_bool(long Local_first_0, bool Local_second_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        this.Field_first = Local_first_0;
        this.Field_second = Local_second_1;
    }
}
internal sealed partial class Class_u0_GenericsPair_of_bool_int
{
    internal bool Field_first;
    internal long Field_second;
    internal Class_u0_GenericsPair_of_bool_int(bool Local_first_0, long Local_second_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        this.Field_first = Local_first_0;
        this.Field_second = Local_second_1;
    }
}
internal sealed partial class Class_u0_GenericsPair_of_int_bool
{
    internal Class_u0_GenericsPair_of_int_bool(Columns_u0_GenericsPair_of_int_bool store, int at, byte _)
    {
        this.Field_first = store.Column_first[at];
        this.Field_second = store.Column_second[at];
    }
    internal void AddTo(Columns_u0_GenericsPair_of_int_bool store) => store.Add(this.Field_first, this.Field_second);
    internal void PutInto(Columns_u0_GenericsPair_of_int_bool store, int at)
    {
        store.Column_first[at] = this.Field_first;
        store.Column_second[at] = this.Field_second;
    }
}
internal readonly partial struct Class_row_of_u0_GenericsPair_of_int_bool(Columns_u0_GenericsPair_of_int_bool store, int at)
{
    private readonly Columns_u0_GenericsPair_of_int_bool store = store;
    private readonly int at = at;
    internal long Field_first => store.Column_first[at];
    internal void Set_first(long value) => store.Column_first[at] = value;
    internal bool Field_second => store.Column_second[at];
    internal void Set_second(bool value) => store.Column_second[at] = value;
    internal Class_u0_GenericsPair_of_int_bool Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_GenericsPair_of_int_bool
{
    private int count;
    internal long[] Column_first = [];
    internal bool[] Column_second = [];
    internal Columns_u0_GenericsPair_of_int_bool() { }
    internal Columns_u0_GenericsPair_of_int_bool(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_GenericsPair_of_int_bool At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_first, length);
        Array.Resize(ref Column_second, length);
    }
    internal void Add(Class_u0_GenericsPair_of_int_bool row) => row.AddTo(this);
    internal void Add(long Local_first, bool Local_second)
    {
        int at = count;
        if (at == Column_first.Length) Grow();
        Column_first[at] = Local_first;
        Column_second[at] = Local_second;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_GenericsPair_of_int_bool row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_first[at] = Column_first[last];
        Column_second[at] = Column_second[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_GenericsPair_of_int_bool store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_GenericsPair_of_int_bool Current => new(store, at);
    }
}
internal sealed partial class Class_u0_GenericsPair_of_bool_int
{
    internal Class_u0_GenericsPair_of_bool_int(Columns_u0_GenericsPair_of_bool_int store, int at, byte _)
    {
        this.Field_first = store.Column_first[at];
        this.Field_second = store.Column_second[at];
    }
    internal void AddTo(Columns_u0_GenericsPair_of_bool_int store) => store.Add(this.Field_first, this.Field_second);
    internal void PutInto(Columns_u0_GenericsPair_of_bool_int store, int at)
    {
        store.Column_first[at] = this.Field_first;
        store.Column_second[at] = this.Field_second;
    }
}
internal readonly partial struct Class_row_of_u0_GenericsPair_of_bool_int(Columns_u0_GenericsPair_of_bool_int store, int at)
{
    private readonly Columns_u0_GenericsPair_of_bool_int store = store;
    private readonly int at = at;
    internal bool Field_first => store.Column_first[at];
    internal void Set_first(bool value) => store.Column_first[at] = value;
    internal long Field_second => store.Column_second[at];
    internal void Set_second(long value) => store.Column_second[at] = value;
    internal Class_u0_GenericsPair_of_bool_int Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_GenericsPair_of_bool_int
{
    private int count;
    internal bool[] Column_first = [];
    internal long[] Column_second = [];
    internal Columns_u0_GenericsPair_of_bool_int() { }
    internal Columns_u0_GenericsPair_of_bool_int(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_GenericsPair_of_bool_int At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_first, length);
        Array.Resize(ref Column_second, length);
    }
    internal void Add(Class_u0_GenericsPair_of_bool_int row) => row.AddTo(this);
    internal void Add(bool Local_first, long Local_second)
    {
        int at = count;
        if (at == Column_first.Length) Grow();
        Column_first[at] = Local_first;
        Column_second[at] = Local_second;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_GenericsPair_of_bool_int row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_first[at] = Column_first[last];
        Column_second[at] = Column_second[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_GenericsPair_of_bool_int store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_GenericsPair_of_bool_int Current => new(store, at);
    }
}
internal sealed partial class Class_u0_ConstructorUsesSelfNode
{
    internal Class_u0_ConstructorUsesSelfNode(Columns_u0_ConstructorUsesSelfNode store, int at, byte _)
    {
        this.Field_a = store.Column_a[at];
        this.Field_b = store.Column_b[at];
    }
    internal void AddTo(Columns_u0_ConstructorUsesSelfNode store) => store.Add(this.Field_a, this.Field_b);
    internal void PutInto(Columns_u0_ConstructorUsesSelfNode store, int at)
    {
        store.Column_a[at] = this.Field_a;
        store.Column_b[at] = this.Field_b;
    }
}
internal readonly partial struct Class_row_of_u0_ConstructorUsesSelfNode(Columns_u0_ConstructorUsesSelfNode store, int at)
{
    private readonly Columns_u0_ConstructorUsesSelfNode store = store;
    private readonly int at = at;
    internal long Field_a => store.Column_a[at];
    internal void Set_a(long value) => store.Column_a[at] = value;
    internal long Field_b => store.Column_b[at];
    internal void Set_b(long value) => store.Column_b[at] = value;
    internal Class_u0_ConstructorUsesSelfNode Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_ConstructorUsesSelfNode
{
    private int count;
    internal long[] Column_a = [];
    internal long[] Column_b = [];
    internal Columns_u0_ConstructorUsesSelfNode() { }
    internal Columns_u0_ConstructorUsesSelfNode(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_ConstructorUsesSelfNode At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_a, length);
        Array.Resize(ref Column_b, length);
    }
    internal void Add(Class_u0_ConstructorUsesSelfNode row) => row.AddTo(this);
    internal void Add(long Local_a, long Local_b)
    {
        int at = count;
        if (at == Column_a.Length) Grow();
        Column_a[at] = Local_a;
        Column_b[at] = Local_b;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_ConstructorUsesSelfNode row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_a[at] = Column_a[last];
        Column_b[at] = Column_b[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_ConstructorUsesSelfNode store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_ConstructorUsesSelfNode Current => new(store, at);
    }
}
internal sealed partial class Class_u0_EnumsJob
{
    internal Class_u0_EnumsJob(Columns_u0_EnumsJob store, int at, byte _)
    {
        this.Field_kind = store.Column_kind[at];
        this.Field_cost = store.Column_cost[at];
    }
    internal void AddTo(Columns_u0_EnumsJob store) => store.Add(this.Field_kind, this.Field_cost);
    internal void PutInto(Columns_u0_EnumsJob store, int at)
    {
        store.Column_kind[at] = this.Field_kind;
        store.Column_cost[at] = this.Field_cost;
    }
}
internal readonly partial struct Class_row_of_u0_EnumsJob(Columns_u0_EnumsJob store, int at)
{
    private readonly Columns_u0_EnumsJob store = store;
    private readonly int at = at;
    internal Enum_u0_EnumsKind Field_kind => store.Column_kind[at];
    internal void Set_kind(Enum_u0_EnumsKind value) => store.Column_kind[at] = value;
    internal long Field_cost => store.Column_cost[at];
    internal Class_u0_EnumsJob Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_EnumsJob
{
    private int count;
    internal Enum_u0_EnumsKind[] Column_kind = [];
    internal long[] Column_cost = [];
    internal Columns_u0_EnumsJob() { }
    internal Columns_u0_EnumsJob(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_EnumsJob At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_kind, length);
        Array.Resize(ref Column_cost, length);
    }
    internal void Add(Class_u0_EnumsJob row) => row.AddTo(this);
    internal void Add(Enum_u0_EnumsKind Local_kind, long Local_cost)
    {
        int at = count;
        if (at == Column_kind.Length) Grow();
        Column_kind[at] = Local_kind;
        Column_cost[at] = Local_cost;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_EnumsJob row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_kind[at] = Column_kind[last];
        Column_cost[at] = Column_cost[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_EnumsJob store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_EnumsJob Current => new(store, at);
    }
}
internal sealed partial class Class_u0_LambdasPoint
{
    internal Class_u0_LambdasPoint(Columns_u0_LambdasPoint store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
        this.Field_y = store.Column_y[at];
    }
    internal void AddTo(Columns_u0_LambdasPoint store) => store.Add(this.Field_x, this.Field_y);
    internal void PutInto(Columns_u0_LambdasPoint store, int at)
    {
        store.Column_x[at] = this.Field_x;
        store.Column_y[at] = this.Field_y;
    }
}
internal readonly partial struct Class_row_of_u0_LambdasPoint(Columns_u0_LambdasPoint store, int at)
{
    private readonly Columns_u0_LambdasPoint store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal long Field_y => store.Column_y[at];
    internal void Set_y(long value) => store.Column_y[at] = value;
    internal Class_u0_LambdasPoint Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_LambdasPoint
{
    private int count;
    internal long[] Column_x = [];
    internal long[] Column_y = [];
    internal Columns_u0_LambdasPoint() { }
    internal Columns_u0_LambdasPoint(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_LambdasPoint At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
        Array.Resize(ref Column_y, length);
    }
    internal void Add(Class_u0_LambdasPoint row) => row.AddTo(this);
    internal void Add(long Local_x, long Local_y)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        Column_y[at] = Local_y;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_LambdasPoint row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        Column_y[at] = Column_y[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_LambdasPoint store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_LambdasPoint Current => new(store, at);
    }
}
internal sealed partial class Class_u0_StructsPoint
{
    internal Class_u0_StructsPoint(Columns_u0_StructsPoint store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
        this.Field_y = store.Column_y[at];
    }
    internal void AddTo(Columns_u0_StructsPoint store) => store.Add(this.Field_x, this.Field_y);
    internal void PutInto(Columns_u0_StructsPoint store, int at)
    {
        store.Column_x[at] = this.Field_x;
        store.Column_y[at] = this.Field_y;
    }
}
internal readonly partial struct Class_row_of_u0_StructsPoint(Columns_u0_StructsPoint store, int at)
{
    private readonly Columns_u0_StructsPoint store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal long Field_y => store.Column_y[at];
    internal void Set_y(long value) => store.Column_y[at] = value;
    internal Class_u0_StructsPoint Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_StructsPoint
{
    private int count;
    internal long[] Column_x = [];
    internal long[] Column_y = [];
    internal Columns_u0_StructsPoint() { }
    internal Columns_u0_StructsPoint(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_StructsPoint At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
        Array.Resize(ref Column_y, length);
    }
    internal void Add(Class_u0_StructsPoint row) => row.AddTo(this);
    internal void Add(long Local_x, long Local_y)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        Column_y[at] = Local_y;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_StructsPoint row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        Column_y[at] = Column_y[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_StructsPoint store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_StructsPoint Current => new(store, at);
    }
}
internal sealed partial class Class_u0_StructsBall
{
    internal Class_u0_StructsBall(Columns_u0_StructsBall store, int at, byte _)
    {
        this.Field_x = store.Column_x[at];
    }
    internal void AddTo(Columns_u0_StructsBall store) => store.Add(this.Field_x);
    internal void PutInto(Columns_u0_StructsBall store, int at)
    {
        store.Column_x[at] = this.Field_x;
    }
}
internal readonly partial struct Class_row_of_u0_StructsBall(Columns_u0_StructsBall store, int at)
{
    private readonly Columns_u0_StructsBall store = store;
    private readonly int at = at;
    internal long Field_x => store.Column_x[at];
    internal void Set_x(long value) => store.Column_x[at] = value;
    internal Class_u0_StructsBall Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_StructsBall
{
    private int count;
    internal long[] Column_x = [];
    internal Columns_u0_StructsBall() { }
    internal Columns_u0_StructsBall(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_StructsBall At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_x, length);
    }
    internal void Add(Class_u0_StructsBall row) => row.AddTo(this);
    internal void Add(long Local_x)
    {
        int at = count;
        if (at == Column_x.Length) Grow();
        Column_x[at] = Local_x;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_StructsBall row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_x[at] = Column_x[last];
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_StructsBall store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_StructsBall Current => new(store, at);
    }
}
internal sealed partial class Class_u0_StructsJob
{
    internal Class_u0_StructsJob(Columns_u0_StructsJob store, int at, byte _)
    {
        this.Field_kind = store.Column_kind[at];
        this.Field_name = store.Column_name[at];
        this.Field_done = store.Column_done[at];
    }
    internal void AddTo(Columns_u0_StructsJob store) => store.Add(this.Field_kind, this.Field_name, this.Field_done);
    internal void PutInto(Columns_u0_StructsJob store, int at)
    {
        store.Column_kind[at] = this.Field_kind;
        store.Column_name[at] = this.Field_name;
        store.Column_done[at] = this.Field_done;
    }
}
internal readonly partial struct Class_row_of_u0_StructsJob(Columns_u0_StructsJob store, int at)
{
    private readonly Columns_u0_StructsJob store = store;
    private readonly int at = at;
    internal Enum_u0_StructsKind Field_kind => store.Column_kind[at];
    internal void Set_kind(Enum_u0_StructsKind value) => store.Column_kind[at] = value;
    internal string Field_name => store.Column_name[at];
    internal bool Field_done => store.Column_done[at];
    internal void Set_done(bool value) => store.Column_done[at] = value;
    internal Class_u0_StructsJob Snapshot() => new(store, at, 0);
}
internal sealed class Columns_u0_StructsJob
{
    private int count;
    internal Enum_u0_StructsKind[] Column_kind = [];
    internal string[] Column_name = [];
    internal bool[] Column_done = [];
    internal Columns_u0_StructsJob() { }
    internal Columns_u0_StructsJob(long capacity)
    {
        if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), "InvertedArray capacity is negative");
    }
    internal long Size => count;
    private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException("InvertedArray index out of bounds");
    internal Class_row_of_u0_StructsJob At(long index) => new(this, Checked(index));
    private void Grow()
    {
        int length = count == 0 ? 4 : checked(count * 2);
        Array.Resize(ref Column_kind, length);
        Array.Resize(ref Column_name, length);
        Array.Resize(ref Column_done, length);
    }
    internal void Add(Class_u0_StructsJob row) => row.AddTo(this);
    internal void Add(Enum_u0_StructsKind Local_kind, string Local_name, bool Local_done)
    {
        int at = count;
        if (at == Column_kind.Length) Grow();
        Column_kind[at] = Local_kind;
        Column_name[at] = Local_name;
        Column_done[at] = Local_done;
        count = at + 1;
    }
    internal void Put(long index, Class_u0_StructsJob row) => row.PutInto(this, Checked(index));
    internal void EraseSwap(long index)
    {
        int at = Checked(index), last = count - 1;
        Column_kind[at] = Column_kind[last];
        Column_name[at] = Column_name[last];
        Column_done[at] = Column_done[last];
        Column_name[last] = null!;
        count = last;
    }
    internal Rows Entries => new(this);
    internal struct Rows(Columns_u0_StructsJob store)
    {
        private int at = -1;
        public readonly Rows GetEnumerator() => this;
        public bool MoveNext() => ++at < store.count;
        public readonly Class_row_of_u0_StructsJob Current => new(store, at);
    }
}
internal readonly partial struct Class_row_of_u0_ReceiversBall
{
    internal void Call_jump()
    {
        this.Call_move(100L);
        return;
    }
}
internal readonly partial struct Class_row_of_u0_ReceiversBall
{
    internal void Call_shrink(long Local_by_0)
    {
        this.Set_x(checked(this.Field_x - Local_by_0));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_ReceiversBall
{
    internal long Call_twice()
    {
        return checked(this.Field_x * 2L);
    }
}
internal readonly partial struct Class_row_of_u0_Particle
{
    internal void Call_step(long Local_dt_0)
    {
        this.Set_x(checked(this.Field_x + checked(this.Field_v * Local_dt_0)));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_Particle
{
    internal long Call_twice()
    {
        return checked(this.Call_energy() * 2L);
    }
}
internal static partial class NominalProgram
{
    internal static void Call_u0_functions_push(Class_row_of_u0_Particle Local_p_0, long Local_by_1)
    {
        Local_p_0.Set_x(checked(Local_p_0.Field_x + Local_by_1));
        Local_p_0.Call_step(1L);
        return;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_functions_gap(Class_row_of_u0_Particle Local_a_0, long Local_scale_1, Class_row_of_u0_Particle Local_b_2)
    {
        return checked((checked(Local_b_2.Field_x - Local_a_0.Field_x)) * Local_scale_1);
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_functions_speed(Class_row_of_u0_Particle Local_p_0)
    {
        return Local_p_0.Field_v;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_functions_gap(Class_row_of_u0_Particle Local_a_0, long Local_scale_1, Class_u0_Particle Local_b_2)
    {
        return checked((checked(Local_b_2.Field_x - Local_a_0.Field_x)) * Local_scale_1);
    }
}
internal readonly partial struct Class_row_of_u0_Point
{
    internal void Call_shift(long Local_by_0)
    {
        this.Set_x(checked(this.Field_x + Local_by_0));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_Point
{
    internal long Call_total()
    {
        return checked(this.Field_x + this.Field_y);
    }
}
internal readonly partial struct Class_row_of_u0_OrdinaryColumnsCell
{
    internal void Call_grow(long Local_by_0)
    {
        if ((this.Field_live))
        {
            this.Set_n(checked(this.Field_n + Local_by_0));
        }
        return;
    }
}
internal readonly partial struct Class_row_of_u0_GenericsPair_of_int_bool
{
    internal void Call_replace(long Local_first_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        this.Set_first(Local_first_0);
        return;
    }
}
internal readonly partial struct Class_row_of_u0_GenericsPair_of_int_bool
{
    internal long Call_get()
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return this.Field_first;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_order_sum(Class_row_of_u0_Point Local_p_0, long Local_k_1)
    {
        return checked(checked(Local_p_0.Field_x + Local_p_0.Field_y) + Local_k_1);
    }
}
internal readonly partial struct Class_row_of_u0_EnumsJob
{
    internal long Call_size_of()
    {
        return this.Field_cost;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_accepts_ownership_bump(Class_row_of_u0_Point Local_p_0)
    {
        Local_p_0.Set_x(checked(Local_p_0.Field_x + 10L));
        return Local_p_0.Field_x;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_recursion_climb(Class_row_of_u0_Point Local_p_0, Columns_u0_Point Local_all_1, long Local_i_2)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        if (((Local_i_2 == Local_all_1.Size)))
        {
            return Local_p_0.Field_x;
        }
        return checked(checked(Local_all_1.At(Local_i_2).Field_x * Local_p_0.Field_y) + NominalProgram.Call_u0_recursion_climb(Local_all_1.At(Local_i_2), Local_all_1, checked(Local_i_2 + 1L)));
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_recursion_mix(long Local_a_0, Class_row_of_u0_Point Local_p_1, Columns_u0_Point Local_all_2, Class_row_of_u0_Point Local_q_3)
    {
        return checked(checked(checked(checked(Local_a_0 * 1000L) + checked(Local_p_1.Field_x * 100L)) + checked(Local_all_2.At(1L).Field_y * 10L)) + Local_q_3.Field_y);
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_inferred_generic_same_of_u0_5f_Point(Class_row_of_u0_Point Local_value_0, long Local_n_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return Local_n_1;
    }
}
internal static partial class NominalProgram
{
    internal static void Call_u0_missing8_touch(Class_row_of_u0_Point Local_p_0)
    {
        return;
    }
}
internal readonly partial struct Class_row_of_u0_LambdasPoint
{
    internal long Call_apply(Func<long, long> Local_f_0)
    {
        return checked(Local_f_0(this.Field_x) + Local_f_0(this.Field_y));
    }
}
internal readonly partial struct Class_row_of_u0_LambdasPoint
{
    internal long Call_scaled(long Local_by_0)
    {
        long Local_x_1 = this.Field_x;
        Func<long, long> Local_g_3 = ((Func<long, long>)((long Local_n_2) => checked(checked(Local_n_2 * Local_by_0) + Local_x_1)));
        return Local_g_3(this.Field_y);
    }
}
internal readonly partial struct Class_row_of_u0_LambdasPoint
{
    internal long Call_counted()
    {
        long Local_n_0 = this.Field_x;
        Func<long> Local_g_1 = ((Func<long>)(() => {
Local_n_0 = checked(Local_n_0 + 1L);
return Local_n_0;
}));
        return checked(Local_g_1() + Local_g_1());
    }
}
internal readonly partial struct Class_row_of_u0_LambdasPoint
{
    internal void Call_change(Func<long, long> Local_f_0)
    {
        this.Set_x(Local_f_0(this.Field_x));
        return;
    }
}
internal static partial class NominalProgram
{
    internal static void Call_u0_lambdas_move(Class_row_of_u0_LambdasPoint Local_p_0, Func<long, long> Local_f_1)
    {
        Local_p_0.Set_y(Local_f_1(Local_p_0.Field_y));
        return;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_lambdas_on(Class_row_of_u0_LambdasPoint Local_p_0, Func<long, long> Local_f_1)
    {
        return Local_f_1(Local_p_0.Field_x);
    }
}
internal readonly partial struct Class_row_of_u0_StructsPoint
{
    internal void Call_shift(long Local_by_0)
    {
        this.Set_x(checked(this.Field_x + Local_by_0));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_StructsPoint
{
    internal long Call_total()
    {
        return checked(this.Field_x + this.Field_y);
    }
}
internal readonly partial struct Class_row_of_u0_StructsPoint
{
    internal long Call_scaled(long Local_by_0)
    {
        return checked(this.Call_total() * Local_by_0);
    }
}
internal sealed partial class Class_u0_StructsBox
{
    internal long Call_pick_of_int(long Local_a_0, long Local_b_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return ((this.Field_w > this.Field_h) ? Local_a_0 : Local_b_1);
    }
}
internal readonly partial struct Class_row_of_u0_GenericsPair_of_int_bool
{
    internal long Call_first_twice(long Local_other_0)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return this.Field_first;
    }
}
internal readonly partial struct Class_row_of_u0_StructsBall
{
    internal void Call_up()
    {
        this.Set_x(checked(this.Field_x + 1L));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_StructsBall
{
    internal long Call_odd()
    {
        return checked(this.Call_twice() + this.Call_one());
    }
}
internal readonly partial struct Class_row_of_u0_ReceiversBall
{
    internal void Call_move(long Local_by_0)
    {
        this.Set_x(checked(this.Field_x + Local_by_0));
        return;
    }
}
internal readonly partial struct Class_row_of_u0_Particle
{
    internal long Call_energy()
    {
        return checked(this.Field_v * this.Field_v);
    }
}
internal readonly partial struct Class_row_of_u0_StructsBall
{
    internal long Call_twice()
    {
        return checked(this.Field_x * 2L);
    }
}
internal readonly partial struct Class_row_of_u0_StructsBall
{
    private long Call_one()
    {
        return 1L;
    }
}
internal static partial class NominalProgram
{
    internal static long Call_u0_inferred_generic_same_of_u0_5f_Point(Class_u0_Point Local_value_0, long Local_n_1)
    {
        System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();
        return Local_n_1;
    }
}
