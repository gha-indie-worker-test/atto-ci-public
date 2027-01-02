using System;
using System.Buffers.Binary;

namespace AttoDense;

internal sealed class GuestFault(int code) : Exception
{
    internal readonly int Code = code;
}

// A single invocation borrows its caller's span. No offsets survive Run.
// Validate signed offsets and lengths before narrowing or multiplying.
internal ref struct Frame
{
    private Span<byte> bytes;
    private int used;

    internal Frame(Span<byte> region)
    {
        if (region.Length > 1048576) throw new GuestFault(3);
        bytes = region;
        used = 0;
        bytes.Clear();
    }

    internal long Reserve(long size)
    {
        if (size < 0 || size > bytes.Length - used) throw new GuestFault(3);
        int start = used;
        used += (int)size;
        return start;
    }

    private Span<byte> Slot(long address)
    {
        if (address < 0 || address > used - 8) throw new GuestFault(10);
        return bytes.Slice((int)address, 8);
    }

    internal long Int(long address) => BinaryPrimitives.ReadInt64LittleEndian(Slot(address));
    internal double Float(long address) => BinaryPrimitives.ReadDoubleLittleEndian(Slot(address));
    internal bool Bool(long address) => Slot(address)[0] != 0;
    internal void Put(long address, long value) => BinaryPrimitives.WriteInt64LittleEndian(Slot(address), value);
    internal void Put(long address, double value) => BinaryPrimitives.WriteDoubleLittleEndian(Slot(address), value);
    internal void Put(long address, bool value) => Slot(address)[0] = (byte)(value ? 1 : 0);

    internal long Cell(long array, long index)
    {
        if (index < 0 || index >= Int(array)) throw new GuestFault(10);
        return checked(Int(array + 16) + index * 8);
    }

    internal long Storage(long array, long count, bool grow)
    {
        long length = Int(array), capacity = Int(array + 8), data = Int(array + 16);
        if (count < length || count > bytes.Length / 8) throw new GuestFault(3);
        if (grow && data + capacity * 8 == used)
        {
            Reserve((count - capacity) * 8);
            return data;
        }
        long next = Reserve(count * 8);
        bytes.Slice(checked((int)data), checked((int)length * 8)).CopyTo(bytes[(int)next..]);
        return next;
    }
}
