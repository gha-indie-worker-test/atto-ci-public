namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private static readonly NominalType BytesType = new("Bytes");
        private static readonly NominalType NioListener = new("NioListener");
        private static readonly NominalType NioConnection = new("NioConnection");
        private static readonly NominalType NioReader = new("NioReader");
        private static readonly NominalType NioWriter = new("NioWriter");
        private static readonly NominalType NioSplit = new("NioSplit", NioReader, NioWriter, Arity: 2);
        private bool usesNetwork, usesBytes;

        private static bool IsNioType(NominalType type) =>
            type == NioListener || type == NioConnection || type == NioReader || type == NioWriter || type == NioSplit;
        private static bool IsMovableNio(NominalType type) =>
            type == NioConnection || type == NioReader || type == NioWriter;

        private bool ContainsNioOwner(NominalType type, HashSet<string>? visited = null)
        {
            if (IsNioType(type)) return true;
            if (type.Argument is { } argument && ContainsNioOwner(argument, visited)) return true;
            if (type.Error is { } error && ContainsNioOwner(error, visited)) return true;
            if (type.OwningEnum)
                return (visited ??= new HashSet<string>(StringComparer.Ordinal)).Add(type.Name) && EnumFields(type).Any(field => ContainsNioOwner(field, visited));
            if (!classes.TryGetValue(type.Name, out Class? declaration)) return false;
            visited ??= new HashSet<string>(StringComparer.Ordinal);
            if (!visited.Add(type.Name)) return false;
            return declaration.Fields.Any(field => ContainsNioOwner(field.Type, visited));
        }

        private Value BytesConstructor()
        {
            usesBytes = true;
            Expect(".");
            string member = Name();
            if (member == "empty")
            {
                Expect("("); Expect(")");
                return new Value(BytesType, Access.Owned, "SourceBytes.Empty()", Writable: true);
            }
            if (member == "from_list")
            {
                Expect("(");
                if (Take("["))
                {
                    var values = new List<string>();
                    if (!Take("]"))
                    {
                        do
                        {
                            Value value = Expression(expected: Int);
                            RequireType(value, Int);
                            values.Add(value.Code);
                        } while (Take(","));
                        Expect("]");
                    }
                    Expect(")");
                    return new Value(BytesType, Access.Owned,
                        $"SourceBytes.FromList(new long[] {{ {string.Join(", ", values)} }})", Writable: true);
                }
                var array = new NominalType("Array", Int);
                Value source = Expression(expected: array);
                RequireType(source, array); EnsureReadable(source); Expect(")");
                return new Value(BytesType, Access.Owned, $"SourceBytes.FromList({source.Code}.Entries)", Writable: true);
            }
            if (member == "from_string")
            {
                string args = Arguments([new Parameter("text", Text, ParameterMode.Value)]);
                return new Value(BytesType, Access.Owned, $"SourceBytes.FromString({args})", Writable: true);
            }
            throw Error("BYTES", "unknown checked Bytes constructor " + member);
        }

        private Value BytesMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            switch (member)
            {
                case "size":
                    Expect("("); Expect(")");
                    return new Value(Int, Access.Value, receiver.Code + ".Size");
                case "byte_at":
                {
                    string args = Arguments([new Parameter("index", Int, ParameterMode.Value)], receiver);
                    return new Value(Int, Access.Value, $"{receiver.Code}.ByteAt({args})");
                }
                case "index_of":
                {
                    string args = Arguments([new Parameter("byte", Int, ParameterMode.Value),
                        new Parameter("from", Int, ParameterMode.Value)], receiver);
                    return new Value(Int, Access.Value, $"{receiver.Code}.IndexOf({args})");
                }
                case "slice":
                {
                    string args = Arguments([new Parameter("start", Int, ParameterMode.Value),
                        new Parameter("end", Int, ParameterMode.Value)], receiver);
                    return new Value(BytesType, Access.Owned, $"{receiver.Code}.Slice({args})", Writable: true);
                }
                case "concat":
                case "equals":
                {
                    string args = Arguments([new Parameter("other", BytesType, ParameterMode.Borrow)], receiver);
                    return member == "concat"
                        ? new Value(BytesType, Access.Owned, $"{receiver.Code}.Concat({args})", Writable: true)
                        : new Value(Bool, Access.Value, $"{receiver.Code}.ContentEquals({args})");
                }
                case "copy":
                    Expect("("); Expect(")");
                    return new Value(BytesType, Access.Owned, receiver.Code + ".Copy()", Writable: true);
                case "to_utf8":
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Option", Text), Access.Owned,
                        $"GuestBytes.ToUtf8({receiver.Code})", Writable: true);
                case "close":
                    Expect("("); Expect(")");
                    receiver = ConsumeIntrinsicReceiver(receiver);
                    return new Value(Void, Access.Value, receiver.Code + ".Close()");
                default: throw Error("BYTES", "unsupported checked Bytes operation " + member);
            }
        }

        private Value NetworkOperation()
        {
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "network listener requires root suspension authority");
            Expect(".");
            string operation = Name();
            if (operation != "listen_async") throw Error("NETWORK", "unknown network operation " + operation);
            string args = Arguments([new Parameter("host", Text, ParameterMode.Value), new Parameter("port", Int, ParameterMode.Value)]);
            return new Value(new NominalType("Future", NioListener), Access.Owned,
                FutureExpression(NioListener, $"SourceHttpEnvironment.ListenTcpAsync({args})"));
        }

        private Value NioMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            if (method!.ActorKey is not null || inStateGuard)
                throw Error("NETWORK", "TCP capabilities require an admitted source task");
            if (member == "close_async" && receiver.Type != NioSplit)
            {
                Expect("("); Expect(")");
                receiver = ConsumeIntrinsicReceiver(receiver);
                return new Value(ResponseFuture, Access.Owned, receiver.Code + ".CloseAsync()");
            }
            if (receiver.Type == NioListener)
            {
                Expect("("); Expect(")");
                if (member == "local_port_async")
                    return new Value(new NominalType("Future", Int), Access.Owned,
                        FutureExpression(Int, receiver.Code + ".LocalPortAsync()"));
                if (member == "accept_async")
                    return new Value(new NominalType("Future", NioConnection), Access.Owned,
                        FutureExpression(NioConnection, receiver.Code + ".AcceptAsync()"));
            }
            if (receiver.Type == NioConnection && member == "split")
            {
                Expect("("); Expect(")");
                receiver = ConsumeIntrinsicReceiver(receiver);
                return new Value(NioSplit, Access.Owned, receiver.Code + ".Split()", Writable: true);
            }
            if ((receiver.Type == NioConnection || receiver.Type == NioReader) && member == "read_owned_bytes_async")
            {
                EnsureWritable(receiver);
                string args = Arguments([new Parameter("maximum", Int, ParameterMode.Value)], receiver, mutableReceiver: true);
                return new Value(new NominalType("Future", BytesType), Access.Owned,
                    FutureExpression(BytesType, $"{receiver.Code}.ReadOwnedBytesAsync({args})"));
            }
            if ((receiver.Type == NioConnection || receiver.Type == NioWriter) && member == "write_owned_bytes_async")
            {
                EnsureWritable(receiver);
                string args = Arguments([new Parameter("bytes", BytesType, ParameterMode.Take)], receiver, mutableReceiver: true);
                return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.WriteOwnedBytesAsync({args})");
            }
            throw Error("NETWORK", "unknown TCP capability operation " + member);
        }

        private void ReadTupleDestructure(int indentation)
        {
            bool mutable = Take("let");
            if (!mutable && !Take("const")) Expect("val");
            Expect("(");
            var names = new List<string> { Name() };
            while (Take(",")) names.Add(Name());
            Expect(")"); Expect("=");
            Value tuple = Expression();
            Expect(";");
            if (tuple.Type == NioSplit)
            {
                if (names.Count != 2) throw Error("TYPE", "TCP split destructure requires two bindings");
                tuple = ConsumeIntrinsicReceiver(tuple);
                string temporary = "__nio_split_" + nextBinding++;
                Line(indentation, $"var {temporary} = {tuple.Code};");
                Binding reader = Bind(names[0], NioReader, owner: true, mutable: false, writable: true);
                Binding writer = Bind(names[1], NioWriter, owner: true, mutable: false, writable: true);
                Line(indentation, $"SourceNioReader {reader.Code} = {temporary}.TakeReader();");
                Line(indentation, $"SourceNioWriter {writer.Code} = {temporary}.TakeWriter();");
                return;
            }
            if (protocolParts.ContainsKey(tuple.Type.Name))
            {
                BindStep(tuple, names, mutable, indentation);
                return;
            }
            if (tuple.Type.Product)
            {
                DestructureProduct(tuple, names, mutable, indentation);
                return;
            }
            if (!tuple.Type.Tuple || names.Count != tuple.Type.Arity)
                throw Error("TYPE", "tuple destructure must match fixed product arity");
            string product = "__tuple_" + nextBinding++;
            Line(indentation, $"var {product} = {tuple.Code};");
            for (int at = 0; at < names.Count; at++)
            {
                Binding slot = Bind(names[at], tuple.Type.Argument!, owner: false, mutable: mutable);
                Line(indentation, $"{TypeCode(slot.Type)} {slot.Code} = {product}.Get({at}L);");
            }
        }

        private void EmitTcpTaskCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestTcpTasks
                {
                    internal static SourceTaskHandle<TResult> Start<TCapture, TResult>(TCapture capture,
                        Func<TCapture, IReadOnlyList<ISourceTcpMove>> selectMoves, Func<TCapture, Task<TResult>> body,
                        bool discard = false) =>
                        SourceHttpEnvironment.StartOwnedTask(selectMoves(capture), () => body(capture), discard);
                }
                """);
        }

        private void EmitBytesCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestBytes
                {
                    internal static GuestOption<string> ToUtf8(SourceBytes value) =>
                        value.ToUtf8() is { } text ? GuestOption<string>.Some(text) : GuestOption<string>.None();
                    internal static void Replace(ref SourceBytes target, SourceBytes value)
                    {
                        SourceBytes? prior = target;
                        target = value;
                        if (prior is not null && !object.ReferenceEquals(prior, value)) prior.Close();
                    }
                    internal static void ReplaceElement(GuestArray<SourceBytes> array, long index, SourceBytes value)
                    {
                        SourceBytes prior;
                        try { prior = array.Get(index); }
                        catch { value.Close(); throw; }
                        array.Set(index, value);
                        prior.Close();
                    }
                }
                """);
        }
    }
}
