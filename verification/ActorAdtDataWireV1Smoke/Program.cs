using Ores.Net.Runtime;

static void Check(bool ok, string reason)
{
    if (!ok) throw new Exception(reason);
}
static byte[] Hex(string text) => Convert.FromHexString(text);
static void Exact(ActorAdtDataWireV1.Value value, string expected)
{
    byte[] bytes = ActorAdtDataWireV1.Encode(value);
    Check(bytes.SequenceEqual(Hex(expected)), "wire drift");
    Check(ActorAdtDataWireV1.Decode(bytes) == value, "ADT identity lost");
}
static void Deny(byte[] bytes)
{
    try { _ = ActorAdtDataWireV1.Decode(bytes); }
    catch (FormatException) { return; }
    throw new Exception("malformed DATA or CONTROL spoof admitted");
}

Exact(new ActorAdtDataWireV1.None(), "41544144010100");
Exact(new ActorAdtDataWireV1.SomeOk(42), "415441440101012a00000000000000");
Exact(new ActorAdtDataWireV1.SomeOk(-1), "41544144010101ffffffffffffffff");
Exact(new ActorAdtDataWireV1.SomeOk(long.MinValue), "415441440101010000000000000080");
Exact(new ActorAdtDataWireV1.SomeErr(""), "415441440101020000");
Exact(new ActorAdtDataWireV1.SomeErr("é"), "415441440101020200c3a9");
var random = new Random(20261116);
for (int i = 0; i < 256; i++)
{
    var bits = new byte[8];
    random.NextBytes(bits);
    var value = new ActorAdtDataWireV1.SomeOk(BitConverter.ToInt64(bits));
    Check(ActorAdtDataWireV1.Decode(ActorAdtDataWireV1.Encode(value)) == value,
        "random signed i64 payload drift");
}
for (int length = 0; length <= 256; length += 2)
{
    var value = new ActorAdtDataWireV1.SomeErr(new string('x', length));
    Check(ActorAdtDataWireV1.Decode(ActorAdtDataWireV1.Encode(value)) == value,
        "bounded Err length drift");
}
var good = Hex("415441440101020200c3a9");
for (int length = 0; length < good.Length; length++)
    Deny(good.AsSpan(0, length).ToArray());
for (int index = 0; index < 7; index++)
{
    var broken = good.ToArray();
    broken[index] = index == 6 ? (byte)127 : (byte)(broken[index] ^ 1);
    Deny(broken);
}
Deny(Hex("41544144010100ff"));
Deny(Hex("4154414401010100000000000000"));
Deny(Hex("415441440101020300c3a9"));
Deny(Hex("415441440101020200c328"));
var oversized = new byte[266];
good.AsSpan(0, 7).CopyTo(oversized);
Deny(oversized);
try
{
    _ = ActorAdtDataWireV1.Encode(new ActorAdtDataWireV1.SomeErr("\uD800"));
    throw new Exception("unpaired UTF-16 surrogate encoded");
}
catch (ArgumentException) { }
try
{
    _ = ActorAdtDataWireV1.Encode(new ActorAdtDataWireV1.SomeErr(new string('x', 257)));
    throw new Exception("unbounded Err encoded");
}
catch (ArgumentException) { }
int accepted = 0;
for (int a=0;a<256;a++) for (int b=0;b<256;b++)
{
    byte[] wire=Hex("4154414401010202000000");
    wire[9]=(byte)a;wire[10]=(byte)b;
    bool valid=(a<128&&b<128)||(a>=194&&a<=223&&b>=128&&b<=191);
    if(valid){Check(ActorAdtDataWireV1.Encode(ActorAdtDataWireV1.Decode(wire)).SequenceEqual(wire),"UTF8 reencode");accepted++;}
    else Deny(wire);
}
Check(accepted==18304,"UTF8 domain count");
for (int n=0;n<65536;n++)
{
    byte[] wire=Hex("41544144010102010078");
    wire[7]=(byte)n;wire[8]=(byte)(n>>8);
    if(n==1)Check(ActorAdtDataWireV1.Decode(wire)==new ActorAdtDataWireV1.SomeErr("x"),"length 1");
    else Deny(wire);
}
for(int t=3;t<256;t++){byte[] wire=Hex("41544144010100");wire[6]=(byte)t;Deny(wire);}
Exact(new ActorAdtDataWireV1.SomeErr("\uFEFF"),"415441440101020300efbbbf");
Console.WriteLine("ADT_DOMAIN_PASS|utf8=65536|accepted=18304|lengths=65536|tags=253");
Console.WriteLine("NET_ADT_DATA_WIRE_V1_PASS|profiles=6|control_authority=none|guest_execution=no");
