using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using Ores.Net.Runtime;
using F = Ores.Net.Runtime.StdinByteFramer.Status;
using S = Ores.Net.Runtime.StdinLeaseHost.Status;
using K = Ores.Net.Runtime.StdinLeaseHost.Kind;

static void Check(bool ok) { if (!ok) throw new Exception("stdin invariant"); }
static string Oracle(byte[] data, int limit)
{
    var outp = new List<string>(); int start = 0;
    for (int i = 0; i <= data.Length; i++)
    {
        if (i < data.Length && data[i] != 10) continue;
        if (i == data.Length && i == start) break;
        int end = i;
        if (i < data.Length && end > start && data[end - 1] == 13) end--;
        if (end - start > limit) { outp.Add("quota"); return string.Join(",", outp); }
        outp.Add(Convert.ToHexString(data.AsSpan(start, end - start))); start = i + 1;
    }
    outp.Add("eof"); return string.Join(",", outp);
}
static string Actual(byte[] data, int limit, int mask, bool empty)
{
    var f = new StdinByteFramer(limit); var outp = new List<string>(); int start = 0;
    if (empty) Check(f.Feed(ReadOnlySpan<byte>.Empty).Status == F.NeedInput);
    for (int end = 1; end <= data.Length; end++)
    {
        if (end < data.Length && (mask & (1 << (end - 1))) == 0) continue;
        while (start < end)
        {
            var s = f.Feed(data.AsSpan(start, end - start));
            Check(s.Consumed > 0 && s.Consumed <= end - start); start += s.Consumed;
            if (s.Status == F.Quota)
            {
                Check(f.Finish() == F.Quota && f.Feed(ReadOnlySpan<byte>.Empty).Status == F.Quota);
                outp.Add("quota"); return string.Join(",", outp);
            }
            if (s.Status == F.Record)
            {
                Check(f.Feed(data.AsSpan(start, end - start)).Status == F.Busy && f.Finish() == F.Busy);
                outp.Add(Convert.ToHexString(f.Record()!));
                Check(f.Acknowledge() && !f.Acknowledge() && f.Record() is null);
            }
            else Check(s.Status == F.NeedInput);
        }
    }
    var terminal = f.Finish();
    if (terminal == F.Quota) { Check(f.Finish() == F.Quota); outp.Add("quota"); return string.Join(",", outp); }
    if (terminal == F.Record) { outp.Add(Convert.ToHexString(f.Record()!)); Check(f.Acknowledge()); }
    else Check(terminal == F.Eof);
    Check(f.Finish() == F.Eof && f.Feed(ReadOnlySpan<byte>.Empty).Status == F.Eof);
    outp.Add("eof"); return string.Join(",", outp);
}
byte[] alphabet = [0,10,13,65,0xc2,0xa2,0xff];
int count = 0;
for (int n = 0, words = 1; n <= 4; n++, words *= alphabet.Length)
for (int w = 0; w < words; w++)
{
    byte[] data = new byte[n]; int v = w;
    for (int i = 0; i < n; i++) { data[i] = alphabet[v % 7]; v /= 7; }
    for (int limit = 1; limit <= 3; limit++)
    for (int mask = 0; mask < 1 << Math.Max(0, n-1); mask++)
    foreach (bool empty in new[]{false,true})
    { Check(Actual(data, limit, mask, empty) == Oracle(data, limit)); count++; }
}
Check(count == 124116);
var max = new byte[65538]; Array.Fill(max, (byte)65); max[65536]=13; max[65537]=10;
var frame = new StdinByteFramer(65536); Check(frame.Feed(max).Status == F.Record);
Check(frame.Record()!.Length == 65536 && frame.Acknowledge() && frame.Finish() == F.Eof);
var psi = new ProcessStartInfo("sh") { RedirectStandardOutput = true, UseShellExecute = false };
psi.ArgumentList.Add("-c"); psi.ArgumentList.Add("printf 'a\\r\\n\\nlast'");
using (var child = Process.Start(psi)!)
{
    using var bytes = new MemoryStream(); child.StandardOutput.BaseStream.CopyTo(bytes); child.WaitForExit();
    Check(child.ExitCode == 0 && Actual(bytes.ToArray(),8,127,true) == "61,,6C617374,eof");
}
byte[] input = Encoding.UTF8.GetBytes("😀\r\n\nlast");
for (int cut=0; cut<6; cut++) foreach(bool before in new[]{false,true})
{
    var h = new StdinLeaseHost(8); var f = new StdinByteFramer(8);
    var a = h.Acquire(K.Stream).Token; Check(h.Request(a).Status == S.Pending);
    var p = h.Start().Ticket; Check(f.Feed(input.AsSpan(0,cut)).Status == F.NeedInput);
    Check(h.Cancel(a)); StdinLeaseHost.Lease? b = null;
    if (before) { b=h.Acquire(K.Read).Token; Check(h.Request(b).Status==S.Pending && h.Start().Ticket is null); }
    var step = f.Feed(input.AsSpan(cut)); Check(step.Status == F.Record && step.Consumed == 6-cut);
    Check(h.Complete(p,f.Record())==S.Ok && f.Acknowledge());
    Check(h.Complete(p,null)==S.StalePhysical && h.Poll(a).Status==S.StaleLease);
    var r = before ? h.Poll(b) : h.Request(h.Acquire(K.Read).Token);
    Check(r.Status==S.Record && r.Record=="😀");
    var s=h.Acquire(K.Stream).Token; Check(h.Request(s).Status==S.Pending);p=h.Start().Ticket;
    Check(f.Feed(input.AsSpan(6)).Consumed==1 && h.Complete(p,f.Record())==S.Ok && f.Acknowledge());
    r=h.Poll(s);Check(r.Status==S.Record && r.Record=="");
    Check(h.Request(s).Status==S.Pending);p=h.Start().Ticket;
    Check(f.Feed(input.AsSpan(7)).Status==F.NeedInput && f.Finish()==F.Record);
    Check(h.Complete(p,f.Record())==S.Ok && f.Acknowledge());r=h.Poll(s);Check(r.Status==S.Record && r.Record=="last");
    Check(h.Request(s).Status==S.Pending);p=h.Start().Ticket;
    Check(f.Finish()==F.Eof && h.Complete(p,null)==S.Ok && h.Poll(s).Status==S.Eof && !h.State.Physical);
}
Console.WriteLine($"PASS {count} exhaustive framing comparisons, OS pipe, max bound, 12 cancellation histories");
