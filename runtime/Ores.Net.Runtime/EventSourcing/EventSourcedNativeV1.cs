using System.Runtime.InteropServices;
using System.Text;

namespace Ores.Net.Runtime.EventSourcing;

/// <summary>
/// EventSourcedHostV1.h of atto-source.llvm, which explains each function.
/// scripts/build-event-sourced-runtime.sh builds the library.
/// </summary>
internal static unsafe partial class EventSourcedNativeV1
{
    private const string Library = "atto_event_sourced", Prefix = "atto_event_sourced_";

    /// <summary>Refuses text that is not valid, because stored text must not change.</summary>
    internal static readonly UTF8Encoding Utf8 = new(false, true);

    /// <summary>Text or bytes of the other side. A view from there lasts until the next call for the actor.</summary>
    [StructLayout(LayoutKind.Sequential)]
    internal readonly struct Bytes(byte* data, long length)
    {
        private readonly byte* _data = data;
        private readonly long _length = length;
        public bool IsNull => _data == null;
        public byte[] ToArray() => new ReadOnlySpan<byte>(_data, checked((int)_length)).ToArray();
        public override string ToString() => Utf8.GetString(_data, checked((int)_length));
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct ReplyView
    {
        public int Status, Duplicate;
        public long Version;
        public Bytes State, Detail;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct EffectView
    {
        public long Position;
        public Bytes Id, Operation, Type, Value;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct StateView
    {
        public long Version, Replayed, Epoch;
        public Bytes State;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct TransactionReplyView
    {
        public int Status, Stored;
        public long Part;
        public Bytes Detail;
    }

    internal sealed class Store() : SafeHandle(0, ownsHandle: true)
    {
        public override bool IsInvalid => handle == 0;
        protected override bool ReleaseHandle()
        {
            CloseStore(handle);
            return true;
        }
    }
    internal sealed class Actor() : SafeHandle(0, ownsHandle: true)
    {
        private Store? _store;
        public override bool IsInvalid => handle == 0;
        /// <summary>The store must stay open until this actor is freed.</summary>
        public void Keep(Store store)
        {
            var kept = false;
            store.DangerousAddRef(ref kept);
            if (kept) _store = store;
        }
        protected override bool ReleaseHandle()
        {
            FreeActor(handle);
            _store?.DangerousRelease();
            return true;
        }
    }

    internal sealed class Transaction() : SafeHandle(0, ownsHandle: true)
    {
        private Actor[] _actors = [];
        public override bool IsInvalid => handle == 0;
        /// <summary>The actors must stay until this is freed.</summary>
        public static Transaction Create(Actor[] actors)
        {
            var kept = 0;
            try
            {
                var handles = new nint[actors.Length];
                for (; kept < actors.Length; kept++)
                {
                    var added = false;
                    actors[kept].DangerousAddRef(ref added);
                    handles[kept] = actors[kept].DangerousGetHandle();
                }
                Transaction all;
                fixed (nint* start = handles) all = NewTransaction(start, handles.Length);
                all._actors = actors;
                return all;
            }
            catch
            {
                while (kept > 0) actors[--kept].DangerousRelease();
                throw;
            }
        }
        protected override bool ReleaseHandle()
        {
            FreeTransaction(handle);
            foreach (var actor in _actors) actor.DangerousRelease();
            return true;
        }
    }

    /// <exception cref="EventSourcedExceptionV1">The key or the program is not valid.</exception>
    internal static Actor Create(EventSourcedStoreV1 store, EventSourcedProgramV1 program, string key)
    {
        ArgumentNullException.ThrowIfNull(store);
        ArgumentNullException.ThrowIfNull(program);
        var error = stackalloc byte[64];
        var name = Name(key);
        Actor actor;
        fixed (byte* start = name) actor = NewActor(store.Handle, program.Address, new(start, name.Length), error);
        if (actor.IsInvalid) throw new EventSourcedExceptionV1(Marshal.PtrToStringUTF8((nint)error)!);
        actor.Keep(store.Handle);
        return actor;
    }

    internal static byte[] Name(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        return Utf8.GetBytes(text);
    }

    // The library copies what it is given.
    internal static int Submit(Actor actor, byte[] operation, ReadOnlySpan<byte> command)
    {
        fixed (byte* start = operation, value = command)
            return Submit(actor, new Bytes(start, operation.Length), new Bytes(value, command.Length));
    }
    internal static int Confirm(Actor actor, byte[] operation, long position)
    {
        fixed (byte* start = operation) return Confirm(actor, new Bytes(start, operation.Length), position);
    }
    internal static EventSourcedReplyV1 Reply(Actor actor)
    {
        Reply(actor, out var reply);
        return new((EventSourcedStatusV1)reply.Status, reply.Version, reply.Duplicate != 0,
            reply.State.IsNull ? null : reply.State.ToArray(), reply.Detail.ToString());
    }
    /// <param name="commands">One for each actor.</param>
    internal static int Commit(Transaction all, byte[] operation, byte[][] commands)
    {
        var views = new Bytes[commands.Length];
        var encoded = commands.SelectMany(command => command).ToArray();
        fixed (byte* start = operation, values = encoded)
        fixed (Bytes* list = views)
        {
            var next = values;
            for (var i = 0; i < commands.Length; next += commands[i++].Length) views[i] = new(next, commands[i].Length);
            return Commit(all, new Bytes(start, operation.Length), list);
        }
    }
    /// <summary>The reply without those of the actors, and whether they have one.</summary>
    internal static (EventSourcedTransactionReplyV1 Reply, bool Stored) Reply(Transaction all)
    {
        Reply(all, out TransactionReplyView reply);
        return (new((EventSourcedStatusV1)reply.Status, reply.Part < 0 ? null : (int)reply.Part, reply.Detail.ToString(), []), reply.Stored != 0);
    }
    internal static EventSourcedEffectV1? TakeEffect(Actor actor) => TakeEffect(actor, out var effect) == 0 ? null
        : new(effect.Id.ToString(), effect.Operation.ToString(), effect.Position, effect.Type.ToString(), effect.Value.ToArray());

    [LibraryImport(Library, EntryPoint = Prefix + "store_open_v1")]
    internal static partial Store OpenStore(Bytes path, Bytes tenant, byte* error);
    [LibraryImport(Library, EntryPoint = Prefix + "store_open_nodes_v1")]
    internal static partial Store OpenNodes(Bytes directory, byte* error);
    [LibraryImport(Library, EntryPoint = Prefix + "store_renew_v1")]
    internal static partial void Renew(Store store);
    [LibraryImport(Library, EntryPoint = Prefix + "store_close_v1")]
    private static partial void CloseStore(nint store);
    [LibraryImport(Library, EntryPoint = Prefix + "actor_new_v1")]
    private static partial Actor NewActor(Store store, nint program, Bytes key, byte* error);
    [LibraryImport(Library, EntryPoint = Prefix + "actor_free_v1")]
    private static partial void FreeActor(nint actor);

    [LibraryImport(Library, EntryPoint = Prefix + "open_v1")]
    internal static partial int Open(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "submit_v1")]
    private static partial int Submit(Actor actor, Bytes operation, Bytes command);
    [LibraryImport(Library, EntryPoint = Prefix + "confirm_v1")]
    private static partial int Confirm(Actor actor, Bytes operation, long position);
    [LibraryImport(Library, EntryPoint = Prefix + "save_v1")]
    internal static partial int Save(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "release_v1")]
    internal static partial int Release(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "work_v1")]
    internal static partial void Work(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "next_v1")]
    internal static partial int Next(Actor actor);

    [LibraryImport(Library, EntryPoint = Prefix + "reply_v1")]
    private static partial void Reply(Actor actor, out ReplyView reply);
    [LibraryImport(Library, EntryPoint = Prefix + "state_of_v1")]
    internal static partial void StateOf(Actor actor, out StateView state);
    [LibraryImport(Library, EntryPoint = Prefix + "take_effect_v1")]
    private static partial int TakeEffect(Actor actor, out EffectView effect);

    [LibraryImport(Library, EntryPoint = Prefix + "transaction_new_v1")]
    private static partial Transaction NewTransaction(nint* actors, long count);
    [LibraryImport(Library, EntryPoint = Prefix + "transaction_free_v1")]
    private static partial void FreeTransaction(nint all);
    [LibraryImport(Library, EntryPoint = Prefix + "transaction_commit_v1")]
    private static partial int Commit(Transaction all, Bytes operation, Bytes* commands);
    [LibraryImport(Library, EntryPoint = Prefix + "transaction_work_v1")]
    internal static partial void Work(Transaction all);
    [LibraryImport(Library, EntryPoint = Prefix + "transaction_next_v1")]
    internal static partial int Next(Transaction all);
    [LibraryImport(Library, EntryPoint = Prefix + "transaction_reply_v1")]
    private static partial void Reply(Transaction all, out TransactionReplyView reply);
}
