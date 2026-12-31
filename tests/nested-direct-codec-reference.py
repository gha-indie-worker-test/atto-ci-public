"""Host-only corpus oracle; not a direct typed decoder implementation or guest evidence."""
import json
import pathlib
import struct
import unittest

CORPUS = pathlib.Path(__file__).resolve().parents[1] / "contracts/fixtures/nested-direct-codec-v1.json"
MIN, MAX = -(1 << 63), (1 << 63) - 1

def require(ok):
    if not ok:
        raise ValueError("invalid fixture frame")

def pairs(items):
    out = {}
    for k, v in items:
        require(k not in out)
        out[k] = v
    return out

def integer(v):
    require(type(v) is int and MIN <= v <= MAX)
    return v

def mp_decode(data):
    pos = 0
    def take(n):
        nonlocal pos
        require(pos + n <= len(data))
        value = data[pos:pos+n]
        pos += n
        return value
    def get(depth=0):
        require(depth <= 8)
        tag = take(1)[0]
        if tag <= 0x7f:
            return tag
        if tag >= 0xe0:
            return tag - 256
        if 0xa0 <= tag <= 0xbf:
            return take(tag & 31).decode("utf-8", errors="strict")
        if 0x80 <= tag <= 0x8f:
            items = []
            for _ in range(tag & 15):
                k = get(depth+1)
                require(type(k) is str)
                items.append((k, get(depth+1)))
            return pairs(items)
        if tag in (0xcc, 0xcd, 0xce, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3):
            width = 1 << ((tag - 0xcc) % 4)
            return integer(int.from_bytes(take(width), "big", signed=tag >= 0xd0))
        raise ValueError("unsupported profile tag")
    result = get()
    require(pos == len(data))
    return result

def mp_encode(v):
    if type(v) is dict:
        require(len(v) < 16)
        return bytes([0x80 + len(v)]) + b"".join(mp_encode(k)+mp_encode(x) for k,x in v.items())
    if type(v) is str:
        b = v.encode("utf-8")
        require(len(b) < 32)
        return bytes([0xa0+len(b)])+b
    v = integer(v)
    if -32 <= v <= 127:
        return bytes([v & 255])
    for i,width in enumerate((1,2,4,8)):
        if v >= 0 and v < 1 << (8*width):
            return bytes([0xcc+i])+v.to_bytes(width,"big")
        if v < 0 and v >= -(1 << (8*width-1)):
            return bytes([0xd0+i])+v.to_bytes(width,"big",signed=True)
    raise ValueError("unrepresentable")

def normalize(value, schema, kind="Root"):
    if kind == "i64":
        return integer(value)
    fields = schema[kind]
    require(type(value) is dict and value.keys() == fields.keys())
    return {key: normalize(value[key], schema, child) for key,child in fields.items()}

def canonical(codec,data,schema):
    if codec == "json":
        value = json.loads(data.decode("utf-8"), object_pairs_hook=pairs,
                           parse_constant=lambda _: (_ for _ in ()).throw(ValueError("nonfinite")))
        return json.dumps(normalize(value,schema),separators=(",",":"),ensure_ascii=False).encode()
    require(codec == "messagepack")
    return mp_encode(normalize(mp_decode(data),schema))

class Corpus(unittest.TestCase):
    def test_exact_corpus(self):
        obj = json.loads(CORPUS.read_text(),object_pairs_hook=pairs)
        self.assertEqual(obj["status"],"CANDIDATE_GUEST_NOT_EXECUTED")
        self.assertEqual(obj["schema"],{"Root":{"foo":"Foo"},"Foo":{"hi":"i64","bar":"Bar"},"Bar":{"m":"i64","a":"Leaf"},"Leaf":{"b":"i64"}})
        ids=set()
        accepted=rejected=controls=0
        for case in obj["cases"]:
            with self.subTest(case=case["id"]):
                self.assertNotIn(case["id"],ids);ids.add(case["id"])
                data=bytes.fromhex(case["input_hex"])
                self.assertEqual(data.hex(),case["input_hex"])
                codec=case["codec"];schema=obj["schema"]
                if case["expected"] == "accept":
                    expected=bytes.fromhex(case["canonical_hex"])
                    self.assertEqual(canonical(codec,data,schema),expected)
                    self.assertEqual(canonical(codec,expected,schema),expected)
                    accepted+=1
                    for i in range(len(data)):
                        with self.assertRaises(ValueError):
                            canonical(codec,data[:i],schema)
                        controls+=1
                    with self.assertRaises(ValueError):
                        canonical(codec,data+b"\x00",schema)
                    controls+=1
                else:
                    self.assertEqual(case["expected"],"reject")
                    self.assertNotIn("canonical_hex",case)
                    with self.assertRaises(ValueError):
                        canonical(codec,data,schema)
                    rejected+=1
        self.assertEqual((accepted,rejected),(8,12))
        self.assertGreater(controls,100)
        print(f"HOST_CODEC_REFERENCE_PASS accepted={accepted} rejected={rejected} truncation_trailing_controls={controls} guest=NOT_EXECUTED")

if __name__ == "__main__":
    unittest.main()
