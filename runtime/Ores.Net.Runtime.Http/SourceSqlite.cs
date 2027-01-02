using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;

namespace Ores.Net.Runtime.Http;

public sealed record SourceDbError(long Code, string Message);
public sealed record SourceOperation<T, E>(T Value, E? Error) where E : class
{
    internal static SourceOperation<T, E> Success(T value) => new(value, null);
    internal static SourceOperation<T, E> Failure(E error) => new(default!, error);
}

/// <summary>Compiler-bound read-only SQLite capability. SQL and parameter
/// values originate in source code. The provider admits one bounded typed
/// prepared cursor operation at a time, with no background database worker.</summary>
public sealed unsafe partial class SourceSqliteConnection : IDisposable
{
    private const int Readonly = 1, FullMutex = 0x10000, PrivateCache = 0x40000, NoFollow = 0x01000000;
    private const int Ok = 0, Authorization = 23, Busy = 5, Misuse = 21;
    internal const int Row = 100, Done = 101, TextType = 3;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    internal readonly object Gate = new();
    private readonly HashSet<SourceSqliteStatement> _statements = [];
    private IntPtr _handle;

    private SourceSqliteConnection(IntPtr handle) => _handle = handle;

    internal static SourceOperation<SourceSqliteConnection, SourceDbError> Open(string path)
    {
        IntPtr database = IntPtr.Zero;
        try
        {
            string authorized = SourceProcessLaunch.AuthorizeRead(path);
            using var admitted = SourceReadFile.Open(authorized, out var identity);
            int status = Native.Open(authorized, out database, Readonly | FullMutex | PrivateCache | NoFollow, IntPtr.Zero);
            if (status != Ok || database == IntPtr.Zero)
                return Failure<SourceSqliteConnection>(status, "SQLite read-only open failed");
            using var checkedPath = SourceReadFile.Open(authorized, out var after);
            if (identity != after || Native.ReadonlyStatus(database, "main") != 1)
                return Failure<SourceSqliteConnection>(Authorization, "SQLite read capability changed during admission");
            if (Native.BusyTimeout(database, 0) != Ok || Native.SetAuthorizer(database, &Authorize, IntPtr.Zero) != Ok)
                return Failure<SourceSqliteConnection>(Authorization, "SQLite read-only policy setup failed");
            Native.Limit(database, 0, 1_048_576); // aggregate row/string/blob length
            Native.Limit(database, 1, 65_536);    // SQL statement bytes
            Native.Limit(database, 2, 128);       // output columns
            Native.Limit(database, 3, 64);        // expression depth
            Native.Limit(database, 4, 32);        // compound select terms
            Native.Limit(database, 9, 128);       // bound parameter index
            var result = new SourceSqliteConnection(database);
            database = IntPtr.Zero;
            return SourceOperation<SourceSqliteConnection, SourceDbError>.Success(result);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException)
        { return Failure<SourceSqliteConnection>(Authorization, error.Message); }
        finally { if (database != IntPtr.Zero) Native.Close(database); }
    }

    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvCdecl)])]
    private static int Authorize(IntPtr _, int action, IntPtr first, IntPtr second, IntPtr database, IntPtr trigger)
    {
        const int Select = 21, Read = 20, Function = 31, Recursive = 33, Deny = 1;
        if (action is Select or Recursive) return Ok;
        if (action == Read) return Marshal.PtrToStringUTF8(database) == "main" ? Ok : Deny;
        if (action != Function) return Deny;
        string? name = Marshal.PtrToStringUTF8(second);
        return name is "load_extension" or "readfile" or "writefile" or "fts3_tokenizer" ? Deny : Ok;
    }

    public SourceOperation<SourceSqliteStatement, SourceDbError> Prepare(string sql)
    {
        lock (Gate)
        {
            if (_handle == IntPtr.Zero) return Failure<SourceSqliteStatement>(Misuse, "SQLite connection is retired");
            if (sql.Contains('\0')) return Failure<SourceSqliteStatement>(Misuse, "SQLite SQL contains NUL");
            byte[] bytes;
            try { bytes = StrictUtf8.GetBytes(sql); }
            catch (EncoderFallbackException) { return Failure<SourceSqliteStatement>(Misuse, "Invalid SQL text"); }
            if (bytes.Length is < 1 or > 65_536) return Failure<SourceSqliteStatement>(Misuse, "SQLite SQL length exceeds quota");
            IntPtr statement = IntPtr.Zero;
            fixed (byte* input = bytes)
            {
                int status = Native.Prepare(_handle, input, bytes.Length, out statement, out IntPtr tail);
                if (status != Ok || statement == IntPtr.Zero)
                {
                    if (statement != IntPtr.Zero) Native.Finalize(statement);
                    return Failure<SourceSqliteStatement>(status, "SQLite statement preparation failed");
                }
                long consumed = (byte*)tail - input;
                if (consumed < 0 || consumed > bytes.Length ||
                    !OnlyWhitespace(bytes.AsSpan((int)consumed)) || Native.StatementReadonly(statement) != 1)
                {
                    Native.Finalize(statement);
                    return Failure<SourceSqliteStatement>(Authorization, "SQLite requires a single read-only statement");
                }
            }
            var result = new SourceSqliteStatement(this, statement);
            _statements.Add(result);
            return SourceOperation<SourceSqliteStatement, SourceDbError>.Success(result);
        }
    }

    private static bool OnlyWhitespace(ReadOnlySpan<byte> bytes)
    {
        foreach (byte value in bytes)
            if (value is not (9 or 10 or 13 or 32)) return false;
        return true;
    }

    internal void Forget(SourceSqliteStatement statement) => _statements.Remove(statement);

    public SourceOperation<bool, SourceDbError> Close()
    {
        lock (Gate)
        {
            if (_handle == IntPtr.Zero) return Failure<bool>(Misuse, "SQLite connection is already retired");
            if (_statements.Count != 0) return Failure<bool>(Busy, "SQLite connection has live prepared statements");
            int status = Native.Close(_handle);
            if (status != Ok) return Failure<bool>(status, "SQLite connection retirement failed");
            _handle = IntPtr.Zero;
            return SourceOperation<bool, SourceDbError>.Success(true);
        }
    }

    public void Dispose()
    {
        lock (Gate)
        {
            if (_handle == IntPtr.Zero) return;
            foreach (SourceSqliteStatement statement in _statements.ToArray()) statement.Close();
            if (Close().Error is { } error) throw new IOException(error.Message);
        }
    }

    internal static SourceOperation<T, SourceDbError> Failure<T>(int code, string message) =>
        SourceOperation<T, SourceDbError>.Failure(new SourceDbError(code == 0 ? Misuse : code, message));

    internal static partial class Native
    {
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_open_v2", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int Open(string path, out IntPtr database, int flags, IntPtr vfs);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_close")]
        internal static partial int Close(IntPtr database);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_db_readonly", StringMarshalling = StringMarshalling.Utf8)]
        internal static partial int ReadonlyStatus(IntPtr database, string name);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_busy_timeout")]
        internal static partial int BusyTimeout(IntPtr database, int milliseconds);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_limit")]
        internal static partial int Limit(IntPtr database, int category, int value);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_set_authorizer")]
        internal static partial int SetAuthorizer(IntPtr database,
            delegate* unmanaged[Cdecl]<IntPtr, int, IntPtr, IntPtr, IntPtr, IntPtr, int> callback, IntPtr context);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_prepare_v2")]
        internal static partial int Prepare(IntPtr database, byte* sql, int bytes, out IntPtr statement, out IntPtr tail);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_stmt_readonly")]
        internal static partial int StatementReadonly(IntPtr statement);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_bind_parameter_count")]
        internal static partial int ParameterCount(IntPtr statement);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_bind_text")]
        internal static partial int BindText(IntPtr statement, int index, byte* text, int bytes, IntPtr destructor);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_step")]
        internal static partial int Step(IntPtr statement);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_column_count")]
        internal static partial int ColumnCount(IntPtr statement);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_column_type")]
        internal static partial int ColumnType(IntPtr statement, int index);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_column_text")]
        internal static partial IntPtr ColumnText(IntPtr statement, int index);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_column_bytes")]
        internal static partial int ColumnBytes(IntPtr statement, int index);
        [LibraryImport("sqlite3", EntryPoint = "sqlite3_finalize")]
        internal static partial int Finalize(IntPtr statement);
    }
}

public sealed unsafe class SourceSqliteStatement
{
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private readonly SourceSqliteConnection _connection;
    private IntPtr _handle;
    private bool _started, _onRow, _finished;

    internal SourceSqliteStatement(SourceSqliteConnection connection, IntPtr handle)
    { _connection = connection; _handle = handle; }

    public SourceOperation<bool, SourceDbError> BindText(long index, string text)
    {
        lock (_connection.Gate)
        {
            if (_handle == IntPtr.Zero || _started || index < 1 || index > SourceSqliteConnection.Native.ParameterCount(_handle))
                return SourceSqliteConnection.Failure<bool>(21, "SQLite parameter is not writable");
            byte[] bytes;
            try { bytes = StrictUtf8.GetBytes(text); }
            catch (EncoderFallbackException) { return SourceSqliteConnection.Failure<bool>(20, "Invalid SQLite parameter text"); }
            if (bytes.Length > 65_536) return SourceSqliteConnection.Failure<bool>(18, "SQLite parameter exceeds byte quota");
            // The non-null sentinel for an empty string distinguishes TEXT from NULL.
            byte[] terminated = new byte[bytes.Length + 1];
            bytes.CopyTo(terminated, 0);
            fixed (byte* value = terminated)
            {
                int status = SourceSqliteConnection.Native.BindText(_handle, (int)index, value, bytes.Length, new IntPtr(-1));
                return status == 0 ? SourceOperation<bool, SourceDbError>.Success(true)
                    : SourceSqliteConnection.Failure<bool>(status, "SQLite parameter binding failed");
            }
        }
    }

    public SourceOperation<bool, SourceDbError> Step()
    {
        lock (_connection.Gate)
        {
            if (_handle == IntPtr.Zero || _finished)
                return SourceSqliteConnection.Failure<bool>(21, "SQLite cursor has retired or finished");
            _started = true;
            int status = SourceSqliteConnection.Native.Step(_handle);
            _onRow = status == SourceSqliteConnection.Row;
            _finished = !_onRow;
            return status is SourceSqliteConnection.Row or SourceSqliteConnection.Done
                ? SourceOperation<bool, SourceDbError>.Success(_onRow)
                : SourceSqliteConnection.Failure<bool>(status, "SQLite cursor step failed");
        }
    }

    public SourceOperation<string, SourceDbError> ColumnText(long index)
    {
        lock (_connection.Gate)
        {
            if (_handle == IntPtr.Zero || !_onRow || index < 0 || index >= SourceSqliteConnection.Native.ColumnCount(_handle) ||
                SourceSqliteConnection.Native.ColumnType(_handle, (int)index) != SourceSqliteConnection.TextType)
                return SourceSqliteConnection.Failure<string>(20, "SQLite column must contain text on a current row");
            IntPtr text = SourceSqliteConnection.Native.ColumnText(_handle, (int)index);
            int length = SourceSqliteConnection.Native.ColumnBytes(_handle, (int)index);
            if (text == IntPtr.Zero || length < 0 || length > 65_536)
                return SourceSqliteConnection.Failure<string>(18, "SQLite text column exceeds byte quota");
            try
            {
                return SourceOperation<string, SourceDbError>.Success(StrictUtf8.GetString(new ReadOnlySpan<byte>(text.ToPointer(), length)));
            }
            catch (DecoderFallbackException) { return SourceSqliteConnection.Failure<string>(20, "Invalid UTF-8 SQLite text column"); }
        }
    }

    public SourceOperation<bool, SourceDbError> Close()
    {
        lock (_connection.Gate)
        {
            if (_handle == IntPtr.Zero) return SourceSqliteConnection.Failure<bool>(21, "SQLite statement is already retired");
            int status = SourceSqliteConnection.Native.Finalize(_handle);
            _handle = IntPtr.Zero;
            _connection.Forget(this);
            return status == 0 ? SourceOperation<bool, SourceDbError>.Success(true)
                : SourceSqliteConnection.Failure<bool>(status, "SQLite statement retirement failed");
        }
    }
}
