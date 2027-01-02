// Generated from a checked .atto actor by oresnet. Do not edit.
#pragma warning disable CS0162, CS0168, CS0219, CS1718 // All of these are legal in AttoLang.
namespace Atto.Generated;
using System.Runtime.InteropServices;
using Ores.Net.Runtime.EventSourcing;
#nullable enable
public static unsafe class EventSourced_Names
{
    public static EventSourcedProgramV1<@Program_, @Open_, string> Program { get; } = new(
        ("demo.names", "Names.program"),
        new("record\u000aProgram:int,Program_:int,ToString:bool,class:string,line1:string,line:string\u000a", WriteState, ReadState), new("enum\u000aOpen{Clone:string,Open:int}\u000aClose{}\u000aEquals{long:bool}\u000aEquals_{}\u000a", WriteCommand, ReadCommand),
        "enum\u000aChanged{by:int}\u000a", new("string", WriteEffect, ReadEffect),
        [252, 191, 17, 202, 252, 127, 95, 249, 147, 191, 150, 205, 94, 104, 8, 239, 39, 39, 215, 181, 83, 138, 43, 166, 246, 56, 117, 244, 220, 157, 140, 0],
        ((nint)(delegate* unmanaged<EventSourcedFunctions_Names.Cell*, int>)&EventSourcedFunctions_Names.Initial,
            (nint)(delegate* unmanaged<EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, long*, int>)&EventSourcedFunctions_Names.Decide,
            (nint)(delegate* unmanaged<EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, int>)&EventSourcedFunctions_Names.ApplyEvent,
            (nint)(delegate* unmanaged<EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, EventSourcedFunctions_Names.Cell*, long*, int>)&EventSourcedFunctions_Names.Effects));

    /// <summary>Takes the actor from its last owner and recovers its state.</summary>
    public static EventSourcedActorV1<@Program_, @Open_, string> Open(EventSourcedStoreV1 store, string key) => new(store, Program, key);

    /// <summary>The same for an actor that never blocks its caller.</summary>
    public static global::System.Threading.Tasks.Task<EventSourcedAsyncActorV1<@Program_, @Open_, string>> OpenAsync(EventSourcedServiceV1 service, string key) =>
        service.OpenAsync(Program, key);

    public sealed record @Program_ { public required long @Program { get; init; } public required long @Program__ { get; init; } public required bool @ToString_ { get; init; } public required string @class { get; init; } public required string @line1 { get; init; } public required string @line { get; init; } }

    public abstract record @Open_
    {
        private @Open_() { }
        public sealed record @Open : @Open_ { public required string @Clone_ { get; init; } public required long @Open_ { get; init; } }
        public sealed record @Close : @Open_;
        public sealed record @Equals__ : @Open_ { public required bool @long { get; init; } }
        public sealed record @Equals_ : @Open_;
    }

    private static void WriteState(EventSourcedWriterV1 to, @Program_ value)
    { to.Int(value.@Program); to.Int(value.@Program__); to.Bool(value.@ToString_); to.Text(value.@class); to.Text(value.@line1); to.Text(value.@line); }
    private static @Program_ ReadState(ref EventSourcedReaderV1 from) => new @Program_ { @Program = from.Int(), @Program__ = from.Int(), @ToString_ = from.Bool(), @class = from.Text(), @line1 = from.Text(), @line = from.Text() };

    private static void WriteCommand(EventSourcedWriterV1 to, @Open_ value)
    {
        switch (value)
        {
            case @Open_.@Open one: to.Case(1); to.Text(one.@Clone_); to.Int(one.@Open_); break;
            case @Open_.@Close one: to.Case(2); break;
            case @Open_.@Equals__ one: to.Case(3); to.Bool(one.@long); break;
            case @Open_.@Equals_ one: to.Case(4); break;
            default: throw new global::System.ArgumentException("not a value of this enum", nameof(value));
        }
    }
    private static @Open_ ReadCommand(ref EventSourcedReaderV1 from) => from.Case() switch
    {
        1 => new @Open_.@Open { @Clone_ = from.Text(), @Open_ = from.Int() },
        2 => new @Open_.@Close(),
        3 => new @Open_.@Equals__ { @long = from.Bool() },
        4 => new @Open_.@Equals_(),
        _ => throw EventSourcedReaderV1.Corrupt(),
    };

    private static void WriteEffect(EventSourcedWriterV1 to, string value) => to.Text(value);
    private static string ReadEffect(ref EventSourcedReaderV1 from) => from.Text();
}
#nullable disable
internal static unsafe class EventSourcedFunctions_Names
{
    public struct Cell
    {
        public long Number;
        public byte* Text;
    }

    [UnmanagedCallersOnly]
    public static int Initial(Cell* to)
    {
        int failed = 0;
        to[0].Number = 1;
        to[1].Number = 1L;
        to[2].Number = 2L;
        to[3].Number = true ? 1 : 0;
        to[4] = Constant("a\u0000"u8);
        to[5] = Constant("c\u0000"u8);
        to[6] = Constant("b\u0000"u8);
        return failed;
    }

    [UnmanagedCallersOnly]
    public static int Decide(Cell* state, Cell* command, Cell* to, long* count)
    {
        int failed = 0;
        if (failed != 0) return failed;
        *count = 0;
        return 0;
    }

    [UnmanagedCallersOnly]
    public static int ApplyEvent(Cell* state, Cell* change, Cell* to)
    {
        int failed = 0;
        to[0] = state[0];
        to[1] = state[1];
        to[2] = state[2];
        to[3] = state[3];
        to[4] = state[4];
        to[5] = state[5];
        to[6] = state[6];
        return failed;
    }

    [UnmanagedCallersOnly]
    public static int Effects(Cell* state, Cell* change, Cell* to, long* count)
    {
        int failed = 0;
        to[0].Number = 1;
        to[1] = state[4];
        if (failed != 0) return failed;
        *count = 1;
        return 0;
    }

    private static long Add(long a, long b, int* failed)
    {
        long sum = unchecked(a + b);
        if (((a ^ sum) & (b ^ sum)) < 0) *failed = 1;
        return sum;
    }
    private static long Sub(long a, long b, int* failed)
    {
        long difference = unchecked(a - b);
        if (((a ^ b) & (a ^ difference)) < 0) *failed = 1;
        return difference;
    }
    private static long Mul(long a, long b, int* failed)
    {
        // On magnitudes, 32 bits at a time: at most one high half may be nonzero.
        bool negative = (a ^ b) < 0;
        ulong x = unchecked(a < 0 ? 0UL - (ulong)a : (ulong)a), y = unchecked(b < 0 ? 0UL - (ulong)b : (ulong)b);
        ulong x1 = x >> 32, x0 = x & 0xffffffff, y1 = y >> 32, y0 = y & 0xffffffff;
        ulong high = unchecked(x1 * y0 + y1 * x0), low = unchecked(x0 * y0), product = unchecked(low + (high << 32));
        if ((x1 != 0 && y1 != 0) || (high >> 32) != 0 || product < low ||
            product > (negative ? 0x8000000000000000UL : 0x7fffffffffffffffUL)) *failed = 1;
        return unchecked(negative ? -(long)product : (long)product);
    }
    private static bool Same(Cell a, Cell b)
    {
        if (a.Number != b.Number) return false;
        for (long i = 0; i < a.Number; i++)
            if (a.Text[i] != b.Text[i]) return false;
        return true;
    }
    // The constant is part of the program, so it stays where it is.
    private static Cell Constant(System.ReadOnlySpan<byte> zeroEnded)
    {
        Cell cell;
        cell.Number = zeroEnded.Length - 1;
        fixed (byte* text = zeroEnded) cell.Text = text;
        return cell;
    }
}
