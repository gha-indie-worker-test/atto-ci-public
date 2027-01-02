using System.Runtime.CompilerServices;
using System.Runtime.ExceptionServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <param name="Domain">Namespace of the keys.</param>
public sealed record AttoDurableAddressV1(string Tenant, string Domain, string ActorType, string Key);

/// <param name="Schema">Identity of the state schema the bytes were written under.</param>
public sealed record AttoDurableSnapshotV1(string Schema, long Version, byte[] State);

/// <summary>A message with its delivery id, or an output with its output id.</summary>
public sealed record AttoDurableRecordV1(string Id, byte[] Payload);

/// <param name="Epoch">New activation or loss of the bound shard claim fences this key.</param>
/// <param name="Inbox">Accepted messages that have not run, oldest first.</param>
/// <param name="Outbox">Outputs without a delivery receipt, oldest first.</param>
public sealed record AttoDurableActivationV1(long Epoch, AttoDurableSnapshotV1 Snapshot,
    IReadOnlyList<AttoDurableRecordV1> Inbox, IReadOnlyList<AttoDurableRecordV1> Outbox);

/// <summary>How many actors were saved with one state schema, and the state of one of them.</summary>
public sealed record AttoDurableSavedStatesV1(string Schema, long Actors, byte[] Sample);

/// <summary>
/// How many messages that wait to run start with the same payload byte, and the
/// greatest of their payloads, compared as unsigned bytes.
/// </summary>
public sealed record AttoDurableWaitingMessagesV1(long Messages, byte[] Greatest);

/// <summary>What waits for all actors of one type: messages to run, and outputs to deliver.</summary>
public sealed record AttoDurableBacklogV1(long Messages, long Outputs);

/// <summary>A pass over old messages: it goes on after one message number, up to the last one.</summary>
public readonly record struct AttoDurableReceiptPassV1(long After, long Last);

/// <summary>
/// Storage for <see cref="AttoDurableKeyedActorsV1"/>. Every call is one
/// transaction and blocks until it is on disk. Calls fail with
/// InvalidOperationException; a failed Commit may have happened all the same.
/// </summary>
public interface IAttoDurableActorStoreV1
{
    bool Exists(AttoDurableAddressV1 address);
    /// <summary>Keep the fields of a state schema, for a later version that converts it. No change if it is already there.</summary>
    void DescribeState(string schema, string descriptor);
    /// <summary>What <see cref="DescribeState"/> kept, or null.</summary>
    string? StateDescription(string schema);
    /// <summary>Save a key's first state. False if it has state already, which then stands.</summary>
    bool Bootstrap(AttoDurableAddressV1 address, string schema, byte[] state);
    /// <summary>False for a repeat. The same id with other contents throws ArgumentException.</summary>
    bool Enqueue(AttoDurableAddressV1 address, AttoDurableRecordV1 message);
    /// <summary>Become the key's owner. Every earlier owner's writes are refused from now on.</summary>
    AttoDurableActivationV1 Activate(AttoDurableAddressV1 address);
    /// <summary>Consume the oldest message, and save the next state and the outputs with it.</summary>
    /// <param name="convertedFrom">The schema of the stored state if <paramref name="next"/> has another one.</param>
    void Commit(AttoDurableAddressV1 address, long epoch, string consumed, AttoDurableSnapshotV1 next,
        IReadOnlyList<AttoDurableRecordV1> outputs, string? convertedFrom = null);
    void Acknowledge(AttoDurableAddressV1 address, long epoch, string outputId);
    /// <summary>The stored actors of one type, by state schema. Only reads.</summary>
    IReadOnlyList<AttoDurableSavedStatesV1> SavedStates(string tenant, string domain, string actorType);
    /// <summary>The unconsumed messages of one actor type, by first payload byte. Only reads.</summary>
    IReadOnlyList<AttoDurableWaitingMessagesV1> WaitingMessages(string tenant, string domain, string actorType);
    /// <summary>Only reads.</summary>
    AttoDurableBacklogV1 Backlog(string tenant, string domain, string actorType);
    /// <summary>Up to <paramref name="limit"/> keys after <paramref name="after"/>, in order, saved with another schema. Only reads.</summary>
    IReadOnlyList<string> SavedByOthers(string tenant, string domain, string actorType, string schema, string after, int limit);
    /// <summary>Replace the state by the same state in another schema, without consuming a message. Otherwise like Commit.</summary>
    void Convert(AttoDurableAddressV1 address, long epoch, AttoDurableSnapshotV1 next, string convertedFrom);
    /// <summary>
    /// Note the time, in Unix milliseconds, and begin a pass over the messages accepted until
    /// <paramref name="acceptedUntil"/>. Their age is only known between two notes.
    /// </summary>
    AttoDurableReceiptPassV1 BeginReceiptPass(long now, long acceptedUntil);
    /// <summary>
    /// Look at the next <paramref name="limit"/> messages. Remove the receipts of those that have run and
    /// whose outputs were delivered, with these outputs. Returns the rest of the pass, or null at its end.
    /// </summary>
    AttoDurableReceiptPassV1? ForgetReceipts(string tenant, string domain, string actorType, AttoDurableReceiptPassV1 pass, int limit);
}

/// <summary>
/// <see cref="IAttoDurableActorStoreV1"/> in one SQLite file, with the tables
/// and bytes of Java's SqliteDurableActorStore: either can continue an actor the
/// other saved. Each operation runs in a <c>BEGIN IMMEDIATE</c> transaction,
/// which several that wait at once share, so owners in different processes that
/// share the file are fenced from each other by the stored epoch.
///
/// <para>A payload is dropped once its message is consumed or its output is
/// acknowledged. The id and digest stay, as they are what recognizes a repeat,
/// until <see cref="ForgetReceipts"/>.</para>
///
/// <para>Trusted host code only; the host chooses the file. It needs the
/// system's SQLite library, see <see cref="SqliteLibraryV1"/>.</para>
/// </summary>
public sealed unsafe partial class AttoSqliteActorStoreV1 : IAttoDurableActorStoreV1, IDisposable
{
    private const int MaxPayloadBytes = 16 * 1024 * 1024;
    private const string Key = "tenant=?1 AND workflow=?2 AND run=?3 AND node=?4";
    private const int Row = 100, Done = 101, Busy = 5, Waits = 25_000, ReadWriteCreate = 6, FullMutex = 0x10000;
    private static readonly UTF8Encoding Utf8 = new(false, true);

    private readonly object _gate = new();
    private IntPtr _db;

    public AttoSqliteActorStoreV1(string file)
    {
        SqliteLibraryV1.Use();
        var status = Native.Open(Path.GetFullPath(file), out _db, ReadWriteCreate | FullMutex, IntPtr.Zero);
        try {
            if (status != 0) throw Failure("open");
            _ = Native.BusyHandler(_db, &Wait, IntPtr.Zero);
            UseLog();
            Execute("PRAGMA synchronous=FULL");
            Execute("PRAGMA fullfsync=ON"); // macOS: a plain fsync may stay in the drive's cache
            Execute("PRAGMA foreign_keys=ON");
            const string columns = "tenant TEXT NOT NULL, workflow TEXT NOT NULL, run TEXT NOT NULL, node TEXT NOT NULL";
            const string actor = "FOREIGN KEY(tenant, workflow, run, node) REFERENCES durable_actors(tenant, workflow, run, node)";
            Execute("CREATE TABLE IF NOT EXISTS durable_actors ( "
                + $"{columns}, "
                + "epoch INTEGER NOT NULL DEFAULT 0 CHECK(epoch >= 0), "
                + "active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)), "
                + "format_version INTEGER NOT NULL, schema_version INTEGER NOT NULL, "
                + "code_generation TEXT NOT NULL, "
                + "state_version INTEGER NOT NULL CHECK(state_version >= 0), "
                + "state BLOB NOT NULL, state_sha256 TEXT NOT NULL, "
                + "PRIMARY KEY(tenant, workflow, run, node))");
            Execute("CREATE TABLE IF NOT EXISTS durable_inbox ( "
                + "sequence INTEGER PRIMARY KEY AUTOINCREMENT, "
                + $"{columns}, "
                + "delivery_id TEXT NOT NULL, payload BLOB NOT NULL, payload_sha256 TEXT NOT NULL, "
                + "consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0,1)), "
                + "UNIQUE(tenant, workflow, run, node, delivery_id), "
                + $"{actor})");
            Execute("CREATE INDEX IF NOT EXISTS durable_inbox_pending "
                + "ON durable_inbox(tenant, workflow, run, node, sequence) WHERE consumed=0");
            Execute("CREATE TABLE IF NOT EXISTS durable_outbox ( "
                + "sequence INTEGER PRIMARY KEY AUTOINCREMENT, "
                + $"{columns}, "
                + "intent_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, "
                + "payload BLOB NOT NULL, receipt_id TEXT, "
                + "UNIQUE(tenant, workflow, run, node, intent_id), "
                + "UNIQUE(tenant, workflow, run, node, idempotency_key), "
                + $"{actor})");
            Execute("CREATE INDEX IF NOT EXISTS durable_outbox_pending "
                + "ON durable_outbox(tenant, workflow, run, node, sequence) WHERE receipt_id IS NULL");
            // At this time the newest message had this number. So numbers tell how old a message is.
            Execute("CREATE TABLE IF NOT EXISTS durable_inbox_times ( at_ms INTEGER PRIMARY KEY, sequence INTEGER NOT NULL)");
            CreateShardTables();
            Execute("CREATE TABLE IF NOT EXISTS durable_state_schemas ( "
                + "code_generation TEXT PRIMARY KEY, descriptor TEXT NOT NULL)");
        }
        catch {
            Dispose();
            throw;
        }
    }

    /// <summary>
    /// A new file gets its write-ahead log. While another process does the same, SQLite says that
    /// the file is locked and does not ask <see cref="Wait"/>, so this tries again for as long.
    /// </summary>
    private void UseLog()
    {
        for (var times = 0; ; times++) {
            try {
                Execute("PRAGMA journal_mode=WAL");
                return;
            }
            catch (InvalidOperationException) when ((Native.ErrorCode(_db) & 0xff) == Busy && times < Waits) { _ = Native.Sleep(1); }
        }
    }

    /// <summary>
    /// Another connection is writing. SQLite's own waits grow to 100 ms. A process that saves one message
    /// after the other leaves the file free for much less than that in between, so the others would hardly
    /// ever get it. This gives up after about 30 seconds.
    /// </summary>
    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvCdecl)])]
    private static int Wait(IntPtr _, int times)
    {
        if (times >= Waits) return 0;
        _ = Native.Sleep(1);
        return 1;
    }

    public bool Exists(AttoDurableAddressV1 a)
    {
        lock (_gate) return Query($"SELECT 1 FROM durable_actors WHERE {Key}", At(a), _ => true).Count == 1;
    }

    public void DescribeState(string schema, string descriptor) => Transaction(() =>
        Change("INSERT OR IGNORE INTO durable_state_schemas (code_generation,descriptor) VALUES (?1,?2)", [schema, descriptor]));

    public string? StateDescription(string schema)
    {
        lock (_gate)
            return Query("SELECT descriptor FROM durable_state_schemas WHERE code_generation=?1", [schema], row => row.Text(0)).SingleOrDefault();
    }

    public bool Bootstrap(AttoDurableAddressV1 a, string schema, byte[] state) => Transaction(() =>
        Change(
                "INSERT OR IGNORE INTO durable_actors "
                + "(tenant,workflow,run,node,format_version,schema_version,code_generation,state_version,state,state_sha256) "
                + "VALUES (?1,?2,?3,?4,0,0,?5,0,?6,?7)",
                At(a, schema, Checked(state), Digest(state))) == 1);

    public bool Enqueue(AttoDurableAddressV1 a, AttoDurableRecordV1 message) => Transaction(() => {
        var digest = Digest(Checked(message.Payload));
        if (Change(
                "INSERT INTO durable_inbox (tenant,workflow,run,node,delivery_id,payload,payload_sha256) "
                + "VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(tenant,workflow,run,node,delivery_id) DO NOTHING",
                At(a, message.Id, message.Payload, digest)) == 1) return true;
        var first = Query($"SELECT payload_sha256 FROM durable_inbox WHERE {Key} AND delivery_id=?5",
            At(a, message.Id), row => row.Text(0));
        return first is [var known] && known == digest ? false
            : throw new ArgumentException("delivery id reused with other contents: " + message.Id);
    });

    public AttoDurableActivationV1 Activate(AttoDurableAddressV1 a) => Transaction(() => ActivateNow(a));

    /// <summary>In a transaction.</summary>
    private AttoDurableActivationV1 ActivateNow(AttoDurableAddressV1 a)
    {
        if (Change($"UPDATE durable_actors SET active=1, epoch=epoch+1 WHERE {Key} AND epoch < 9223372036854775807", At(a)) != 1)
            throw new InvalidOperationException("actor not provisioned or epoch exhausted");
        var (epoch, format, snapshot, digest) = Query(
            "SELECT epoch,format_version,schema_version,code_generation,state_version,state,state_sha256 "
            + $"FROM durable_actors WHERE {Key}", At(a), row => (row.Int(0), (row.Int(1), row.Int(2)),
                new AttoDurableSnapshotV1(row.Text(3), row.Int(4), row.Blob(5)), row.Text(6))).Single();
        if (format != (0, 0)) throw new InvalidOperationException("saved in an unknown format");
        if (Digest(snapshot.State) != digest) throw new InvalidOperationException("saved state checksum mismatch");
        return new AttoDurableActivationV1(epoch, snapshot, Inbox(a, -1),
            Query($"SELECT intent_id,payload FROM durable_outbox WHERE {Key} AND receipt_id IS NULL ORDER BY sequence",
                At(a), row => new AttoDurableRecordV1(row.Text(0), row.Blob(1))));
    }

    private List<AttoDurableRecordV1> Inbox(AttoDurableAddressV1 a, long limit) =>
        Query($"SELECT delivery_id,payload FROM durable_inbox WHERE {Key} AND consumed=0 ORDER BY sequence LIMIT ?5",
            At(a, limit), row => new AttoDurableRecordV1(row.Text(0), row.Blob(1)));

    public void Commit(AttoDurableAddressV1 a, long epoch, string consumed, AttoDurableSnapshotV1 next,
        IReadOnlyList<AttoDurableRecordV1> outputs, string? convertedFrom = null) => Transaction(() => {
        RequireOwner(a, epoch);
        if (Inbox(a, 1) is not [var oldest] || oldest.Id != consumed)
            throw new InvalidOperationException("not the oldest pending delivery: " + consumed);
        Change($"UPDATE durable_inbox SET consumed=1, payload=x'' WHERE {Key} AND delivery_id=?5", At(a, consumed));
        Replace(a, next, convertedFrom ?? next.Schema);
        foreach (var output in outputs)
            Change(
                "INSERT INTO durable_outbox (tenant,workflow,run,node,intent_id,idempotency_key,payload) "
                + "VALUES (?1,?2,?3,?4,?5,?5,?6)",
                At(a, output.Id, Checked(output.Payload)));
        return true;
    });

    public void Acknowledge(AttoDurableAddressV1 a, long epoch, string outputId) => Transaction(() => {
        RequireOwner(a, epoch);
        return Change($"UPDATE durable_outbox SET receipt_id='delivered', payload=x'' WHERE {Key} AND intent_id=?5 "
            + "AND receipt_id IS NULL", At(a, outputId)) == 1 ? true
            : throw new InvalidOperationException("no output waits for a receipt: " + outputId);
    });

    public IReadOnlyList<AttoDurableSavedStatesV1> SavedStates(string tenant, string domain, string actorType)
    {
        lock (_gate)
            return Query("SELECT a.code_generation, g.actors, a.state FROM durable_actors a JOIN ("
                + "SELECT max(rowid) AS id, count(*) AS actors FROM durable_actors "
                + "WHERE tenant=?1 AND workflow=?2 AND run=?3 GROUP BY code_generation) g ON a.rowid=g.id "
                + "ORDER BY a.code_generation",
                [tenant, domain, actorType], row => new AttoDurableSavedStatesV1(row.Text(0), row.Int(1), row.Blob(2)));
    }

    public AttoDurableBacklogV1 Backlog(string tenant, string domain, string actorType)
    {
        const string of = " WHERE tenant=?1 AND workflow=?2 AND run=?3 AND ";
        lock (_gate)
            return Query($"SELECT (SELECT count(*) FROM durable_inbox{of}consumed=0), (SELECT count(*) FROM durable_outbox{of}receipt_id IS NULL)",
                [tenant, domain, actorType], row => new AttoDurableBacklogV1(row.Int(0), row.Int(1))).Single();
    }

    public IReadOnlyList<AttoDurableWaitingMessagesV1> WaitingMessages(string tenant, string domain, string actorType)
    {
        lock (_gate)
            return Query("SELECT count(*), max(payload) FROM durable_inbox "
                + "WHERE tenant=?1 AND workflow=?2 AND run=?3 AND consumed=0 "
                + "GROUP BY substr(payload,1,1) ORDER BY substr(payload,1,1)",
                [tenant, domain, actorType], row => new AttoDurableWaitingMessagesV1(row.Int(0), row.Blob(1)));
    }

    private void Replace(AttoDurableAddressV1 a, AttoDurableSnapshotV1 next, string savedSchema)
    {
        if (Change("UPDATE durable_actors SET state_version=?5, state=?6, state_sha256=?7, code_generation=?8 "
            + $"WHERE {Key} AND state_version=?5-1 AND code_generation=?9",
            At(a, next.Version, Checked(next.State), Digest(next.State), next.Schema, savedSchema)) != 1)
            throw new InvalidOperationException("the saved state is not the one that was read");
    }

    public void Convert(AttoDurableAddressV1 a, long epoch, AttoDurableSnapshotV1 next, string convertedFrom) => Transaction(() => {
        RequireOwner(a, epoch);
        Replace(a, next, convertedFrom);
        return true;
    });

    public IReadOnlyList<string> SavedByOthers(string tenant, string domain, string actorType, string schema, string after, int limit)
    {
        lock (_gate)
            return Query("SELECT node FROM durable_actors WHERE tenant=?1 AND workflow=?2 AND run=?3 AND node>?4 "
                + "AND code_generation<>?5 ORDER BY node LIMIT ?6",
                [tenant, domain, actorType, after, schema, (long)limit], row => row.Text(0));
    }

    public AttoDurableReceiptPassV1 BeginReceiptPass(long now, long acceptedUntil) => Transaction(() => {
        Change("INSERT OR REPLACE INTO durable_inbox_times (at_ms,sequence) "
            + "SELECT ?1, coalesce((SELECT seq FROM sqlite_sequence WHERE name='durable_inbox'),0)", [now]);
        return new AttoDurableReceiptPassV1(0, Query("SELECT coalesce(max(sequence),0) FROM durable_inbox_times WHERE at_ms<=?1",
            [acceptedUntil], row => row.Int(0)).Single());
    });

    public AttoDurableReceiptPassV1? ForgetReceipts(string tenant, string domain, string actorType,
        AttoDurableReceiptPassV1 pass, int limit) => Transaction<AttoDurableReceiptPassV1?>(() => {
        var seen = Query("SELECT coalesce(max(sequence),0) FROM (SELECT sequence FROM durable_inbox "
            + "WHERE sequence>?1 AND sequence<=?2 ORDER BY sequence LIMIT ?3)",
            [pass.After, pass.Last, (long)limit], row => row.Int(0)).Single();
        if (seen == 0) return null;
        var old = Query("SELECT sequence,node,delivery_id FROM durable_inbox WHERE sequence>?1 AND sequence<=?2 AND consumed=1 "
            + "AND tenant=?3 AND workflow=?4 AND run=?5",
            [pass.After, seen, tenant, domain, actorType], row => (Sequence: row.Int(0), Key: row.Text(1), Id: row.Text(2)));
        // Outputs are {ID}/0, {ID}/1 and so on. `0` comes after `/`. This may find those of a
        // message {ID}/..., which only matter as long as they wait, too.
        const string outputs = $"FROM durable_outbox WHERE {Key} AND intent_id>?5 AND intent_id<?6";
        foreach (var (sequence, key, id) in old) {
            var range = At(new(tenant, domain, actorType, key), id + "/", id + "0");
            if (Query($"SELECT 1 {outputs} AND receipt_id IS NULL LIMIT 1", range, _ => true).Count == 1) continue;
            Change($"DELETE {outputs}", range);
            Change("DELETE FROM durable_inbox WHERE sequence=?1", [sequence]);
        }
        return pass with { After = seen };
    });

    private void RequireOwner(AttoDurableAddressV1 a, long epoch)
    {
        // A successor may own the shard without having activated this key yet.
        // Local activations have no binding for their epoch.
        if (Query($"SELECT 1 FROM durable_actors WHERE {Key} AND epoch=?5 AND active=1 "
            + $"AND NOT EXISTS (SELECT 1 FROM durable_actor_claims c WHERE {Key} AND actor_epoch=?5 "
            + "AND NOT EXISTS (SELECT 1 FROM durable_shards s WHERE s.tenant=c.tenant AND s.workflow=c.workflow "
            + "AND s.run=c.run AND s.shard=c.shard AND s.owner=c.owner AND s.epoch=c.shard_epoch))",
            At(a, epoch), _ => true).Count != 1)
            throw new InvalidOperationException($"epoch {epoch} no longer owns {a.Key}");
    }

    private static object[] At(AttoDurableAddressV1 a, params object[] more) =>
        [a.Tenant, a.Domain, a.ActorType, a.Key, .. more];

    private static byte[] Checked(byte[] bytes) => bytes.Length <= MaxPayloadBytes ? bytes
        : throw new ArgumentException("durable actor payload exceeds 16 MiB");

    private static string Digest(byte[] bytes) => System.Convert.ToHexStringLower(SHA256.HashData(bytes));

    private sealed class Work(Action run)
    {
        public readonly Action Run = run;
        public Exception? Failure;
    }

    private const int MostWorksAtOnce = 64;
    private readonly object _joining = new();
    private List<Work>? _open; // others may still join it

    /// <summary>
    /// Runs the operation in a transaction and returns when the drive has it. Callers that wait for each
    /// other share one transaction, since each commit takes as long as the drive needs, whatever is in
    /// it: while one thread commits, others gather here, and then the first of them runs all. An operation
    /// that fails is undone without the others. If the commit fails, all of them fail.
    /// </summary>
    private T Transaction<T>(Func<T> operation)
    {
        T value = default!;
        var mine = new Work(() => value = operation());
        List<Work> group;
        bool first;
        lock (_joining) {
            first = _open is not { Count: < MostWorksAtOnce };
            if (first) Monitor.Enter(_open = []); // the first has its lock until all are saved
            group = _open!;
            group.Add(mine);
        }
        if (first) {
            try {
                lock (_gate) {
                    lock (_joining) if (_open == group) _open = null;
                    Run(group);
                }
            }
            finally { Monitor.Exit(group); }
        }
        else lock (group) { }
        if (mine.Failure is { } failure) ExceptionDispatchInfo.Throw(failure);
        return value;
    }

    private void Run(List<Work> group)
    {
        var alone = group.Count == 1;
        try {
            Execute("BEGIN IMMEDIATE");
            foreach (var work in group) {
                if (!alone) Execute("SAVEPOINT one");
                try { work.Run(); }
                catch (Exception failure) {
                    work.Failure = failure;
                    if (alone || Native.Autocommit(_db) != 0) throw; // a full disk, for example, ends the whole transaction
                    Execute("ROLLBACK TO one");
                }
                if (!alone) Execute("RELEASE one");
            }
            Execute("COMMIT");
        }
        catch (Exception failure) {
            foreach (var work in group) work.Failure ??= alone ? failure : new InvalidOperationException(failure.Message, failure);
            try { if (_db != IntPtr.Zero && Native.Autocommit(_db) == 0) Execute("ROLLBACK"); }
            catch (InvalidOperationException) { } // the next transaction cannot begin, and says so
        }
    }

    private void Execute(string sql) => Query(sql, [], _ => true);

    private int Change(string sql, object[] values)
    {
        Query(sql, values, _ => true);
        return Native.Changes(_db);
    }

    private readonly struct Cursor(IntPtr statement)
    {
        public long Int(int column) => Native.ColumnInt64(statement, column);
        public string Text(int column) => Utf8.GetString(Blob(column));
        public byte[] Blob(int column)
        {
            var bytes = Native.ColumnBlob(statement, column); // before its length, as SQLite requires
            return new ReadOnlySpan<byte>((void*)bytes, Native.ColumnBytes(statement, column)).ToArray();
        }
    }

    private List<T> Query<T>(string sql, object[] values, Func<Cursor, T> read)
    {
        ObjectDisposedException.ThrowIf(_db == IntPtr.Zero, this);
        if (Native.Prepare(_db, sql, -1, out var statement, IntPtr.Zero) != 0) throw Failure("prepare");
        try {
            for (var i = 0; i < values.Length; i++) {
                int status;
                if (values[i] is long number) status = Native.BindInt64(statement, i + 1, number);
                else {
                    var bytes = values[i] as byte[] ?? Utf8.GetBytes((string)values[i]);
                    // A null pointer would bind NULL, also for an empty value.
                    fixed (byte* at = bytes.Length == 0 ? new byte[1] : bytes)
                        status = values[i] is byte[] ? Native.BindBlob(statement, i + 1, at, bytes.Length, -1)
                            : Native.BindText(statement, i + 1, at, bytes.Length, -1);
                }
                if (status != 0) throw Failure("bind");
            }
            var rows = new List<T>();
            while (true) {
                var status = Native.Step(statement);
                if (status == Done) return rows;
                if (status != Row) throw Failure("step");
                rows.Add(read(new Cursor(statement)));
            }
        }
        finally { Native.Finalize(statement); }
    }

    private InvalidOperationException Failure(string step) => new($"SQLite durable actor store, {step}: "
        + (_db == IntPtr.Zero ? "no connection" : Marshal.PtrToStringUTF8(Native.ErrorMessage(_db))));

    public void Dispose()
    {
        lock (_gate) {
            if (_db != IntPtr.Zero) Native.Close(_db);
            _db = IntPtr.Zero;
        }
    }

    private static partial class Native
    {
        private const string Library = "sqlite3";
        [LibraryImport(Library, EntryPoint = "sqlite3_open_v2", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int Open(string path, out IntPtr database, int flags, IntPtr vfs);
        [LibraryImport(Library, EntryPoint = "sqlite3_close_v2")]
        internal static partial int Close(IntPtr database);
        [LibraryImport(Library, EntryPoint = "sqlite3_errmsg")]
        internal static partial IntPtr ErrorMessage(IntPtr database);
        [LibraryImport(Library, EntryPoint = "sqlite3_errcode")]
        internal static partial int ErrorCode(IntPtr database);
        [LibraryImport(Library, EntryPoint = "sqlite3_busy_handler")]
        internal static partial int BusyHandler(IntPtr database, delegate* unmanaged[Cdecl]<IntPtr, int, int> handler, IntPtr context);
        [LibraryImport(Library, EntryPoint = "sqlite3_sleep")]
        internal static partial int Sleep(int milliseconds);
        [LibraryImport(Library, EntryPoint = "sqlite3_get_autocommit")]
        internal static partial int Autocommit(IntPtr database);
        [LibraryImport(Library, EntryPoint = "sqlite3_changes")]
        internal static partial int Changes(IntPtr database);
        [LibraryImport(Library, EntryPoint = "sqlite3_prepare_v2", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int Prepare(IntPtr database, string sql, int bytes, out IntPtr statement, IntPtr tail);
        [LibraryImport(Library, EntryPoint = "sqlite3_bind_int64")]
        internal static partial int BindInt64(IntPtr statement, int index, long value);
        [LibraryImport(Library, EntryPoint = "sqlite3_bind_text")]
        internal static partial int BindText(IntPtr statement, int index, byte* text, int bytes, nint copy);
        [LibraryImport(Library, EntryPoint = "sqlite3_bind_blob")]
        internal static partial int BindBlob(IntPtr statement, int index, byte* blob, int bytes, nint copy);
        [LibraryImport(Library, EntryPoint = "sqlite3_step")]
        internal static partial int Step(IntPtr statement);
        [LibraryImport(Library, EntryPoint = "sqlite3_column_int64")]
        internal static partial long ColumnInt64(IntPtr statement, int column);
        [LibraryImport(Library, EntryPoint = "sqlite3_column_blob")]
        internal static partial IntPtr ColumnBlob(IntPtr statement, int column);
        [LibraryImport(Library, EntryPoint = "sqlite3_column_bytes")]
        internal static partial int ColumnBytes(IntPtr statement, int column);
        [LibraryImport(Library, EntryPoint = "sqlite3_finalize")]
        internal static partial int Finalize(IntPtr statement);
    }
}
