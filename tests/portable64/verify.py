"""Run with python verify.py on Linux x86_64 (GCC, Node, pip install ziglang==0.17.1 unicorn pyelftools z3-solver)."""
import ctypes
import itertools
import json
import os
import platform
from pathlib import Path
import random
import subprocess
import sys
import tempfile

from elftools.elf.elffile import ELFFile
import unicorn as u
from unicorn import arm_const as arm, arm64_const as aa, x86_const as x86
from unicorn import riscv_const as rv
import z3 as z

SOURCE = Path(__file__).with_name("checked.c").resolve()
MASK = 2**32 - 1


def prove(mode):
    sub = mode & 1
    signed = bool(mode & 2)
    a, b, c, d = z.BitVecs("a b c d", 32)
    lo = a - c if sub else a + c
    carry = z.If(z.ULT(a, c) if sub else z.ULT(lo, a), z.BitVecVal(1, 32), 0)
    mid = b - d if sub else b + d
    hi = mid - carry if sub else mid + carry
    if signed:
        signs = b ^ d if sub else ~(b ^ d)
        overflow = (signs & (hi ^ b)) < 0
    elif sub:
        overflow = z.Or(z.ULT(b, d), z.ULT(mid, carry))
    else:
        overflow = z.Or(z.ULT(mid, b), z.ULT(hi, mid))
    extend = z.SignExt if signed else z.ZeroExt
    left, right = [extend(1, v) for v in (z.Concat(b, a), z.Concat(d, c))]
    exact = left - right if sub else left + right
    bits = z.Extract(63, 0, exact)
    solver = z.Solver()
    solver.add(z.Or(z.Concat(hi, lo) != bits, overflow != (extend(1, bits) != exact)))
    if solver.check() != z.unsat:
        raise RuntimeError(f"unproven mode {mode}")


def vectors():
    rng = random.Random(1234)
    edges = sorted({(v + dx) % 2**64 for v in (0, 2**31, 2**32, 2**63, 2**64-2**32)
                    for dx in (-1, 0, 1)})
    for mode in range(10):
        if mode < 4:
            prove(mode)
        lower = -2**63 if mode & (2 if mode < 4 else 1) else 0
        pairs = ((rng.getrandbits(64), rng.getrandbits(64)) for _ in range(2048))
        # Uniform full-width products almost always overflow. Exercise successful
        # products as well as divisors small enough to give large quotients.
        small = ((rng.getrandbits(32), rng.getrandbits(31)) for _ in range(512))
        for a, b in itertools.chain(itertools.product(edges, repeat=2), pairs, small):
            x, y = [(n - lower) % 2**64 + lower for n in (a, b)]
            if mode < 4:
                result = x - y if mode & 1 else x + y
            elif mode < 6:
                result = x * y
            elif y:
                quotient = abs(x) // abs(y) * (-1 if (x < 0) != (y < 0) else 1)
                result = quotient if mode < 8 else x - quotient * y
            else:
                result = 0
            error = 2 if mode >= 6 and not y else int(not lower <= result < lower + 2**64)
            out = (123, 456) if error else (result & MASK, result >> 32 & MASK)
            yield (a & MASK, a >> 32, b & MASK, b >> 32, mode, error, *out)


def shift_vectors():
    values = [0, 1, -1, -8, 1 << 31, 1 << 32, 2**63 - 1, -(1 << 63),
              0x123456789abcdef, -0x123456789abcdef]
    counts = [*range(64), -1, -(1 << 63), 64, 65, 1 << 32, (1 << 32) + 1, 2**63 - 1]
    for value, count, mode in itertools.product(values, counts, range(3)):
        bits = value % (1 << 64)
        invalid = not 0 <= count < 64
        out = (123, 456)
        if not invalid:
            result = (bits << count, bits >> count, value >> count)[mode]
            out = (result & MASK, (result >> 32) & MASK)
        yield (bits & MASK, bits >> 32, count & MASK, (count >> 32) & MASK,
               mode, int(invalid), *out)


def span_vectors():
    # Use unbounded arithmetic, independent of the C multiply and subtraction.
    def words(n):
        return (n & MASK, n >> 32)

    for bits in (16, 32, 64):
        limit = (1 << bits) - 1
        for index, stride, width, capacity in itertools.product(
                [0, 1, 2, limit // 8, limit // 8 + 1, limit, 1 << 63],
                [0, 1, 2, 8, limit], [0, 1, 8, limit],
                [0, limit - 1, limit, min(limit + 1, 2**64 - 1)]):
            row = (*words(index), *words(stride), *words(width), *words(capacity))
            offset = index * stride
            for target in (32, 64):
                ok = stride > 0 and offset + width <= capacity < (1 << target)
                row += (int(ok), *words(offset if ok else 123))
            yield row


def emulate(binary, target):
    arch, mode, sp, lr, ret, pc = {
        **{f"riscv{bits}": (u.UC_ARCH_RISCV, flag, rv.UC_RISCV_REG_SP, rv.UC_RISCV_REG_RA,
                            rv.UC_RISCV_REG_A0, rv.UC_RISCV_REG_PC)
           for bits, flag in [(32, u.UC_MODE_RISCV32), (64, u.UC_MODE_RISCV64)]},
        "thumb": (u.UC_ARCH_ARM, u.UC_MODE_THUMB | u.UC_MODE_MCLASS,
                  arm.UC_ARM_REG_SP, arm.UC_ARM_REG_LR, arm.UC_ARM_REG_R0, arm.UC_ARM_REG_PC),
        "aarch64": (u.UC_ARCH_ARM64, 0, aa.UC_ARM64_REG_SP, aa.UC_ARM64_REG_LR,
                    aa.UC_ARM64_REG_X0, aa.UC_ARM64_REG_PC),
        "x86": (u.UC_ARCH_X86, u.UC_MODE_32, x86.UC_X86_REG_ESP, None,
                x86.UC_X86_REG_EAX, x86.UC_X86_REG_EIP),
    }[target]
    cpu = u.Uc(arch, mode)
    stop = 0xf00000
    cpu.mem_map(0x10000, 0xff0000)
    with binary.open("rb") as file:
        elf = ELFFile(file)
        for seg in elf.iter_segments():
            if seg["p_type"] == "PT_LOAD":
                cpu.mem_write(seg["p_vaddr"], seg.data())
        if lr is None:
            cpu.mem_write(stop - 4, stop.to_bytes(4, "little"))
            cpu.reg_write(sp, stop - 4)
        else:
            cpu.reg_write(sp, stop)
            cpu.reg_write(lr, stop | int(target == "thumb"))
        cpu.emu_start(elf.header.e_entry, stop, count=100000000)
    if cpu.reg_read(pc) != stop or cpu.reg_read(ret):
        raise RuntimeError((target, cpu.reg_read(pc), cpu.reg_read(ret)))


def run(tmp):
    if platform.machine() != "x86_64":
        raise RuntimeError("native reference requires Linux AMD64")
    if len(sys.argv) == 2:
        profile = json.loads(Path(sys.argv[1]).read_text())
        targets = profile["targets"]
        expected = {"amd64-linux": (64, "unqualified"),
                    "thumb-freestanding-eabi": (32, "require_fallback_or_reject"),
                    "aarch64-freestanding-none": (64, "unqualified"),
                    "riscv32-freestanding-none": (32, "unqualified"),
                    "riscv64-freestanding-none": (64, "unqualified"),
                    "x86-freestanding-none": (32, "unqualified"),
                    "wasm32-freestanding": (32, "no_shared_memory")}
        for t in targets:
            arch = t["id"].split("-")[0]
            size = {"amd64": [1, 15], "x86": [1, 15], "thumb": [2, 4],
                    "aarch64": [4, 4], "riscv32": [2, 4], "riscv64": [2, 4], "wasm32": None}
            if (t["instruction_bytes"] != size[arch]
                    or t["gpr_bits"] != (None if arch == "wasm32" else t["pointer_bits"])):
                raise ValueError("incompatible register or instruction width")
        if (profile["schema"] != "portable64-v1" or profile["guest"] != "NOT_EXECUTED"
                or len(targets) != len(expected)
                or {t["id"]: (t["pointer_bits"], t["atomic64"]) for t in targets} != expected
                or next(t for t in targets if t["id"].startswith("thumb"))["cpu"] != "cortex_m4"
                or profile["reference"] != dict(endian="little", integer_bits=64, limb_bits=32,
                                                 operations=["add", "sub", "mul", "div", "rem"], signedness=["unsigned", "signed"])):
            raise ValueError("incompatible portability profile")
    elif len(sys.argv) != 1:
        raise ValueError("expected at most one profile path")
    # Wide address oracle. Compare before narrowing or computing a wrapping end.
    for bits in (16, 32, 64):
        off, length, cap = z.BitVecs("off length cap", 64)
        fits = z.And(z.ULE(cap, 2**bits - 1), z.ULE(off, cap), z.ULE(length, cap - off))
        exact = z.And(z.ULE(cap, 2**bits - 1),
                      z.ULE(z.ZeroExt(1, off) + z.ZeroExt(1, length), z.ZeroExt(1, cap)))
        solver = z.Solver()
        solver.add(fits != exact)
        if solver.check() != z.unsat:
            raise RuntimeError(f"unproven span check for {bits}")
    print("3 unsigned span checks proven")
    rows = list(vectors())
    print("4 SMT models proven,", len(rows), "cases per target")
    (tmp / "vectors.h").write_text("static const word cases[][8]={\n" + "".join(
        "{" + ",".join(map(str, row)) + "},\n" for row in rows) + "};\n")
    shifts = list(shift_vectors())
    print(len(shifts), "shift checks per executing target")
    with (tmp / "vectors.h").open("a") as header:
        header.write("static const word shifts[][8]={\n")
        for row in shifts:
            header.write("{" + ",".join(map(str, row)) + "},\n")
        header.write("};\n")
    spans = list(span_vectors())
    print(len(spans), "span checks per executing target")
    with (tmp / "vectors.h").open("a") as header:
        header.write("static const word spans[][14]={\n")
        for row in spans:
            header.write("{" + ",".join(map(str, row)) + "},\n")
        header.write("};\n")
    if js_root := os.environ.get("ATTO_JS_ROOT"):
        for args in ([], ["--jitless"]):
            subprocess.run(["node", *args, SOURCE.with_name("guest.mjs"), js_root],
                           input=json.dumps(rows), text=True, check=True)
    if include := os.environ.get("ATTO_FORGE_INCLUDE"):
        subprocess.check_call(["g++", "-std=c++20", "-O2", "-fsanitize=undefined",
                               "-fno-sanitize-recover=all", "-I", include, "-I", tmp,
                               SOURCE.with_name("forge.cpp"), "-o", tmp / "forge"])
        subprocess.check_call([tmp / "forge"])
    flags = ["-O2", "-I", str(tmp), str(SOURCE), "-o"]
    lib = tmp / "native.so"
    subprocess.check_call(["gcc", "-shared", "-fPIC", "-DADDRESS_BITS=64",
                           "-fsanitize=undefined", "-fno-sanitize-recover=all", *flags, lib])
    failure = ctypes.CDLL(str(lib)).run()
    if failure:
        raise RuntimeError(f"native vector {failure}")
    print("native GCC passed")
    for small in ("avr", "msp430"):
        subprocess.check_call([sys.executable, "-m", "ziglang", "cc", "-target",
                               small + "-freestanding-none", "-ffreestanding", "-DSHARED",
                               "-DADDRESS_BITS=16", "-c", *flags, tmp / (small + ".o")])
        print(small, "object only")
    for triple, width in [("thumb-freestanding-eabi", 32), ("aarch64-freestanding-none", 64),
                          ("riscv32-freestanding-none", 32), ("riscv64-freestanding-none", 64),
                          ("x86-freestanding-none", 32), ("wasm32-freestanding", 32)]:
        arch = triple.split("-")[0]
        wasm = arch == "wasm32"
        binary = tmp / (arch + (".wasm" if wasm else ".elf"))
        options = ["-Wl,--no-entry", "-Wl,--export=run"] if wasm else ["-Wl,-e,run", "-Wl,--image-base=0x10000"]
        if arch == "thumb":
            options.append("-mcpu=cortex_m4")
        subprocess.check_call([sys.executable, "-m", "ziglang", "cc", "-target", triple,
                               "-ffreestanding", "-nostdlib", "-fno-stack-protector",
                               f"-DADDRESS_BITS={width}", *options, *flags, binary])
        if wasm:
            subprocess.check_call(["node", "-e", """
                const mod = new WebAssembly.Module(require('fs').readFileSync(process.argv[1]));
                const failure = new WebAssembly.Instance(mod).exports.run();
                if (failure !== 0) throw Error('vector ' + failure);
            """, binary])
        else:
            emulate(binary, arch)
        print(triple, "passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(Path(directory))
