"""Local test driver for trusted, compiler-generated IR only."""
import ctypes as c
import json
import sys

lib = c.CDLL("libLLVM-19.so")
ptr, i32, string = c.c_void_p, c.c_uint32, c.c_char_p


def call(name, result, types, *args):
    fn = getattr(lib, "LLVM" + name)
    fn.argtypes = types
    fn.restype = result
    return fn(*args)


def checked(name, types, *args):
    error = string()
    if call(name, i32, types + [c.POINTER(string)], *args, c.byref(error)):
        raise RuntimeError(error.value)


def run(data):
    for name in ("LinkInMCJIT", "InitializeX86TargetInfo", "InitializeX86Target",
                 "InitializeX86TargetMC", "InitializeX86AsmPrinter"):
        call(name, None, [])
    context = call("ContextCreate", ptr, [])
    mod, engine = ptr(), ptr()
    raw = data["ir"].encode("ascii")
    buf = call("CreateMemoryBufferWithMemoryRangeCopy", ptr,
               [string, c.c_size_t, string], raw, len(raw), b"regex")
    checked("ParseIRInContext", [ptr, ptr, c.POINTER(ptr)], context, buf, c.byref(mod))
    checked("VerifyModule", [ptr, i32], mod, 2)
    checked("CreateExecutionEngineForModule", [c.POINTER(ptr), ptr], c.byref(engine), mod)
    total = 0
    for index, cases in enumerate(data["vectors"]):
        addr = call("GetFunctionAddress", c.c_uint64, [ptr, string],
                    engine, f"classify{index}".encode())
        if not addr:
            raise RuntimeError("missing JIT symbol")
        classify = c.CFUNCTYPE(c.c_int32, c.POINTER(i32), i32, i32)(addr)
        for points, expected in cases:
            n = len(points)
            array = (i32 * n)(*points)
            if classify(array, n, n) != expected:
                raise ValueError((index, points, expected))
            if n and classify(array, n, n - 1) != -1:
                raise ValueError("budget failure was lost")
            total += 1
        for cp in (0xd800, 0xdfff, 0x110000, 0xffffffff):
            if classify((i32 * 1)(cp), 1, 1) != -2:
                raise ValueError("invalid scalar accepted")
    call("DisposeExecutionEngine", None, [ptr], engine)
    call("ContextDispose", None, [ptr], context)
    print(total)


if __name__ == "__main__":
    run(json.load(sys.stdin))
