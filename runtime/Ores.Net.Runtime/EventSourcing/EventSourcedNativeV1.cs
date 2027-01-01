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

    [LibraryImport(Library, EntryPoint = Prefix + "store_open_v1")]
    internal static partial Store OpenStore(Bytes path, Bytes tenant, byte* error);
    [LibraryImport(Library, EntryPoint = Prefix + "store_close_v1")]
    private static partial void CloseStore(nint store);
    [LibraryImport(Library, EntryPoint = Prefix + "actor_new_v1")]
    internal static partial Actor NewActor(Store store, nint program, Bytes key, byte* error);
    [LibraryImport(Library, EntryPoint = Prefix + "actor_free_v1")]
    private static partial void FreeActor(nint actor);

    [LibraryImport(Library, EntryPoint = Prefix + "open_v1")]
    internal static partial int Open(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "submit_v1")]
    internal static partial int Submit(Actor actor, Bytes operation, Bytes command);
    [LibraryImport(Library, EntryPoint = Prefix + "confirm_v1")]
    internal static partial int Confirm(Actor actor, Bytes operation, long position);
    [LibraryImport(Library, EntryPoint = Prefix + "save_v1")]
    internal static partial int Save(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "release_v1")]
    internal static partial int Release(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "work_v1")]
    internal static partial void Work(Actor actor);
    [LibraryImport(Library, EntryPoint = Prefix + "next_v1")]
    internal static partial int Next(Actor actor);

    [LibraryImport(Library, EntryPoint = Prefix + "reply_v1")]
    internal static partial void Reply(Actor actor, out ReplyView reply);
    [LibraryImport(Library, EntryPoint = Prefix + "state_of_v1")]
    internal static partial void StateOf(Actor actor, out StateView state);
    [LibraryImport(Library, EntryPoint = Prefix + "take_effect_v1")]
    internal static partial int TakeEffect(Actor actor, out EffectView effect);
}
