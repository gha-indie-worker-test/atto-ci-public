using System.Globalization;
using Ores.Net.Runtime;

namespace Ores.Net.Compiler;

public sealed class VerifiedUdpTaskI64Program
{
    internal IReadOnlyList<TaskI64FrameStep> Reader { get; }
    internal IReadOnlyList<TaskI64FrameStep> Child { get; }

    internal VerifiedUdpTaskI64Program(List<TaskI64FrameStep> reader, List<TaskI64FrameStep> child)
    {
        Reader = Array.AsReadOnly(reader.ToArray());
        Child = Array.AsReadOnly(child.ToArray());
    }
}

/// <summary>Checks an owned loopback socket, one datagram exchange and one child task.</summary>
public static class UdpTaskI64Source
{
    public static VerifiedUdpTaskI64Program Check(string source)
    {
        var tokens = TaskI64Source.Tokenize(source, udpSyntax: true);
        int at = 0;
        var names = new HashSet<string>(StringComparer.Ordinal) { "network", "std", "sleep" };
        string Current() => at < tokens.Count ? tokens[at] : "";
        FormatException Error(string message) => new($"UDP Task-i64 token {at}: {message}");
        bool Take(string token)
        {
            if (Current() != token) return false;
            at++;
            return true;
        }
        void Expect(string token)
        {
            if (!Take(token)) throw Error($"expected '{token}'");
        }
        string Name()
        {
            string name = Current();
            if (!TaskI64Source.IsBinding(name) || !names.Add(name) || name is "UdpSocket" or "UdpPacket")
                throw Error("expected a distinct ordinary binding");
            at++;
            return name;
        }
        void Append(List<TaskI64FrameStep> steps, TaskI64FrameStep step)
        {
            if (steps.Count >= RootTaskI64.MaxSuspensionSteps +
                (step.Kind == RootTaskI64.StepComplete ? 1 : 0))
                throw Error("continuation step budget exceeded");
            steps.Add(step);
        }
        void EntryReturn()
        {
            if (!Take("^")) Expect("return");
        }
        Expression Scalar(Dictionary<string, int> slots, string? packet = null)
        {
            var scalar = new List<string>();
            int start = at;
            while (Current() is not ("" or ";"))
            {
                string token = Current();
                if (packet is not null && Take(packet))
                {
                    Expect("."); Expect("bytes"); Expect("("); Expect(")");
                    Expect("."); Expect("size");
                }
                else if (slots.ContainsKey(token) || token is "(" or ")" or "+" or "-" or "*" ||
                    char.IsAsciiDigit(token[0]) && token.All(c => char.IsAsciiDigit(c) || c == '_')) at++;
                else throw Error("expected initialized scalar, packet length or checked int arithmetic");
                if (at - start > 256) throw Error("scalar expression budget exceeded");
                scalar.Add(token);
            }
            Expect(";");
            return OresParser.ParseFrameScalar(string.Join(' ', scalar), slots);
        }

        Take("pub");
        if (!Take("susp")) Expect("suspends");
        Expect("fnc"); Expect("main"); Expect("("); Expect(")"); Expect(":"); Expect("int"); Expect("{");
        Expect("val"); Expect("UdpSocket"); string socket = Name();
        Expect("="); Expect("await"); Expect("network"); Expect("."); Expect("bind_udp");
        Expect("("); Expect("\"127.0.0.1\""); Expect(","); Expect("0"); Expect(")"); Expect(";");

        Expect("val"); Expect("TaskFuture"); Expect("<"); Expect("int"); Expect(">");
        string task = Name();
        Expect("="); Expect("task"); Expect("<"); Expect("int"); Expect(">"); Expect("{");
        var child = new List<TaskI64FrameStep>();
        while (Current() is "await" or "rt")
        {
            if (Take("rt"))
            {
                Expect("cooperate"); Expect(";");
                Append(child, new(RootTaskI64.StepCooperate));
            }
            else
            {
                Expect("await");
                if (Take("std")) { Expect("."); Expect("time"); Expect("."); }
                Expect("sleep"); Expect("(");
                ulong delay = TaskI64Source.ParseDuration(Current());
                at++; Expect(")"); Expect(";");
                Append(child, new(RootTaskI64.StepSleep, delay));
            }
        }
        EntryReturn();
        Append(child, new(RootTaskI64.StepComplete, Value: Scalar([])));
        Expect("}"); Expect(";");

        Expect("val"); Expect("UdpPacket"); string packet = Name();
        Expect("="); Expect("await"); Expect(socket); Expect("."); Expect("recv_from"); Expect("(");
        if (!int.TryParse(Current(), NumberStyles.None, CultureInfo.InvariantCulture, out int limit) ||
            limit is < 1 or > RootTaskI64.MaxUdpReceiveCapacity)
            throw Error($"UDP receive capacity must be 1..{RootTaskI64.MaxUdpReceiveCapacity}");
        at++; Expect(")"); Expect(";");
        Expect("await"); Expect(socket); Expect("."); Expect("send_to"); Expect("(");
        Expect(packet); Expect("."); Expect("source_port"); Expect("("); Expect(")"); Expect(",");
        Expect(packet); Expect("."); Expect("bytes"); Expect("("); Expect(")"); Expect(")"); Expect(";");
        Expect("await"); Expect(socket); Expect("."); Expect("close"); Expect("("); Expect(")"); Expect(";");
        Expect("val"); Expect("int"); string joined = Name();
        Expect("="); Expect("await"); Expect(task); Expect(";");
        EntryReturn();
        var value = Scalar(new Dictionary<string, int>(StringComparer.Ordinal) { [packet] = 1, [joined] = 2 }, packet);
        Expect("}");
        if (at != tokens.Count) throw Error("trailing UDP source");

        return new VerifiedUdpTaskI64Program(
        [
            new(RootTaskI64.StepBindUdp), new(RootTaskI64.StepReceiveUdp, (ulong)limit),
            new(RootTaskI64.StepSendUdp), new(RootTaskI64.StepCloseUdp), new(RootTaskI64.StepJoinUdp),
            new(RootTaskI64.StepComplete, Value: value)
        ], child);
    }
}
