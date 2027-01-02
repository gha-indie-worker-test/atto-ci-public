using System.Runtime.InteropServices;

namespace Ores.Net.Runtime;

/// <summary>
/// Chooses the SQLite that this assembly's <c>sqlite3</c> imports bind to on
/// Windows. The default search ends with PATH, where any program may have left
/// an unrelated <c>sqlite3.dll</c>. Use the one deployed beside the application,
/// or else the one that is part of Windows. Other systems keep the default.
/// </summary>
internal static class SqliteLibraryV1
{
    static SqliteLibraryV1()
    {
        if (!OperatingSystem.IsWindows()) return;
        NativeLibrary.SetDllImportResolver(typeof(SqliteLibraryV1).Assembly, static (name, _, _) => {
            if (name != "sqlite3") return IntPtr.Zero; // the default search
            // A deployed file that does not load is an error, not a reason to use another version.
            string deployed = Path.Combine(AppContext.BaseDirectory, "sqlite3.dll");
            return NativeLibrary.Load(File.Exists(deployed)
                ? deployed : Path.Combine(Environment.SystemDirectory, "winsqlite3.dll"));
        });
    }

    /// <summary>Call before the first import. Later calls do nothing.</summary>
    internal static void Use() { }
}
