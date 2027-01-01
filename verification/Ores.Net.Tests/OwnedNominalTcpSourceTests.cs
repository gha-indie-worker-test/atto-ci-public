using Ores.Net.Compiler;

internal static class OwnedNominalTcpSourceTests
{
    private static void Reject(string source, string diagnostic)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException failure) when (failure.Message.Contains(diagnostic, StringComparison.Ordinal)) { return; }
        throw new Exception("Expected source TCP rejection " + diagnostic);
    }

    internal static void Run()
    {
        string emitted = OresStructuredParser.EmitOwnedNominalCSharp("""
            susp fnc read_half(take! NioReader input) -> int {
                val value = await input.read_owned_bytes_async(64);
                val int size = value.size();
                value.close();
                await input.close_async();
                return size;
            }
            susp fnc write_half(take! NioWriter output) -> int {
                val value = Bytes.from_list([0, 255, 1]);
                await output.write_owned_bytes_async(take! value);
                await output.close_async();
                return 0;
            }
            pub susp fnc main() -> int {
                val listener = await network.listen_async("127.0.0.1", 0);
                val socket = await listener.accept_async();
                await listener.close_async();
                val (input, output) = socket.split();
                val reading = task<int> { return await read_half(take! input); };
                val writing = task<int> { return await write_half(take! output); };
                val int read_code = await reading;
                val int write_code = await writing;
                return read_code + write_code;
            }
            """);
        if (!emitted.Contains("GuestTcpTasks.Start<SourceNioReader, long>", StringComparison.Ordinal) ||
            !emitted.Contains("GuestTcpTasks.Start<SourceNioWriter, long>", StringComparison.Ordinal) ||
            !emitted.Contains(".TakeReader()", StringComparison.Ordinal) ||
            !emitted.Contains(".TakeWriter()", StringComparison.Ordinal))
            throw new Exception("TCP split and task probe did not emit affine transfer");

        const string rootPrefix = """
            pub susp fnc main() -> int {
                val listener = await network.listen_async("127.0.0.1", 0);
                val socket = await listener.accept_async();
                await listener.close_async();
                val (input, output) = socket.split();
            """;
        const string reader = """
            susp fnc read_half(take! NioReader input) -> int {
                await input.close_async();
                return 0;
            }
            """;
        Reject(rootPrefix + """
                await socket.close_async();
                return 0;
            }
            """, "NET_NOMINAL_MOVED");
        Reject(reader + rootPrefix + """
                val once = task<int> { return await read_half(take! input); };
                val twice = task<int> { return await read_half(take! input); };
                return await once + await twice;
            }
            """, "NET_NOMINAL_MOVED");
        Reject(rootPrefix + """
                val reading = task<int> {
                    val value = await input.read_owned_bytes_async(16);
                    return value.size();
                };
                return await reading;
            }
            """, "NET_NOMINAL_OWNERSHIP");
        Reject(rootPrefix + """
                val value = Bytes.from_string("payload");
                await output.write_owned_bytes_async(value);
                return 0;
            }
            """, "NET_NOMINAL_OWNERSHIP");
        Reject(rootPrefix + """
                val endpoint = task<NioReader> { return take! input; };
                val received = await endpoint;
                await received.close_async();
                return 0;
            }
            """, "NET_NOMINAL_OWNERSHIP");
        // Reading or writing changes the socket, so the parameter needs `mut`
        // (atto-spec decisions/2027-01-01-socket-reads-need-mut.md).
        foreach ((string type, string operation) in new[]
        {
            ("NioConnection", "val value = await socket.read_owned_bytes_async(16);\n    value.close();"),
            ("NioConnection", "await socket.write_owned_bytes_async(Bytes.from_list([1]));"),
            ("NioReader", "val value = await socket.read_owned_bytes_async(16);\n    value.close();"),
            ("NioWriter", "await socket.write_owned_bytes_async(Bytes.from_list([1]));"),
        })
        {
            string Function(string mode) =>
                $"susp fnc use_socket({mode}{type} socket) -> int {{\n    {operation}\n    return 0;\n}}\n" +
                "pub fnc main() -> int { return 0; }";
            OresStructuredParser.EmitOwnedNominalCSharp(Function("mut "));
            Reject(Function(""), "operation requires a writable referent");
            Reject(Function("rebind "), "operation requires a writable referent");
        }
        Reject("""
            pub fnc main() -> int {
                val value = Bytes.from_list([1, 2]);
                value.close();
                return value.size();
            }
            """, "NET_NOMINAL_MOVED");
        string reinitialized = OresStructuredParser.EmitOwnedNominalCSharp("""
            pub fnc main() -> int {
                let Option<Bytes> carry = Some(Bytes.from_list([1]));
                val held = take! carry;
                set carry <- None;
                val old = (take! held).unwrap();
                old.close();
                if carry.is_none() do return 0; else return 1; fi
            }
            """);
        if (!reinitialized.Contains("OwnedMove.Take(ref Local_carry", StringComparison.Ordinal))
            throw new Exception("Moved mutable binding did not emit affine reinitialization");
        Reject("""
            pub fnc main() -> int {
                let Option<Bytes> carry = Some(Bytes.from_list([1]));
                val held = take! carry;
                set carry <- Some((take! carry).unwrap());
                return 0;
            }
            """, "NET_NOMINAL_MOVED");
        const string body = "pub fnc main() -> int { return 42; }";
        string unnamed = OresStructuredParser.EmitOwnedNominalCSharp(body);
        string named = OresStructuredParser.EmitOwnedNominalCSharp("use namespace example.server; " + body);
        if (named != unnamed) throw new Exception("Named source header unexpectedly changed single-file generated code");
        Reject("use namespace atto.core.math; " + body, "E_PACKAGE_NAMESPACE");
        Reject("use namespace std.http; " + body, "E_PACKAGE_NAMESPACE");
        Reject("use namespace example; use namespace another; " + body, "NET_NOMINAL");
        Reject("use namespace example..server; " + body, "Invalid identifier");
        Reject(body + " use namespace misplaced;", "NET_NOMINAL");
        Console.WriteLine("ATTO_NET_AFFINE_TCP_SOURCE_CHECK_PASS positives=6 negatives=15 namespace_positive=1 namespace_negative=5");
    }
}
