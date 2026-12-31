#!/bin/sh
# Usage: sh check_shared_loans.sh /path/to/oreslang-llvmc /path/to/atto-source.java
# Requires JDK 25, clang and Python 3 on Linux x86-64.
set -eu
cli=${1:?native compiler required}
java_repo=$(realpath "${2:?Java source checkout required}")
source_file=$(dirname "$0")/shared_loans.atto
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src"
ln -s "$java_repo/src/main/java/dev" "$tmp/src/dev"
cat > "$tmp/Compile.java" <<'JAVA'
import dev.oreslang.parser.ByvalPairSource;
import java.nio.file.*;
public class Compile {
    public static void main(String[] args) throws Exception {
        String input = Files.readString(Path.of(args[0]));
        try {
            String code = ByvalPairSource.compile(input);
            Files.writeString(Path.of(args[1]), code);
        } catch (IllegalArgumentException failure) {
            if (!failure.getMessage().contains("E_BYVAL_")) throw failure;
            System.err.println(failure.getMessage());
            System.exit(2);
        }
    }
}
JAVA
javac -proc:none -sourcepath "$tmp/src" -d "$tmp" "$tmp/Compile.java"
"$cli" --target=x86_64-unknown-linux-gnu "$source_file" > "$tmp/shared.ll"
java -cp "$tmp" Compile "$source_file" "$tmp/AttoPair.java"
reject() {
    expected=$1
    sed "$2" "$source_file" > "$tmp/bad.atto"
    if cmp -s "$source_file" "$tmp/bad.atto"; then exit 1; fi
    native=0
    jvm=0
    "$cli" "$tmp/bad.atto" > "$tmp/bad.ll" 2> "$tmp/llvm.err" || native=$?
    java -cp "$tmp" Compile "$tmp/bad.atto" "$tmp/Bad.java" 2> "$tmp/java.err" || jvm=$?
    test "$native" = 1
    test "$jvm" = 2
    test ! -s "$tmp/bad.ll"
    test ! -e "$tmp/Bad.java"
    grep -q "$expected" "$tmp/llvm.err"
    grep -q "$expected" "$tmp/java.err"
}
# Copy temporaries have no identity or drop obligations in this profile.
# The very same peers below must execute the copy-bearing source.
sed 's/pick(1, p, p)/pick(1, copy! p, copy! p)/' "$source_file" > "$tmp/copy.atto"
if cmp -s "$source_file" "$tmp/copy.atto"; then exit 1; fi
"$cli" --target=x86_64-unknown-linux-gnu "$tmp/copy.atto" > "$tmp/copy.ll"
java -cp "$tmp" Compile "$tmp/copy.atto" "$tmp/copy.java"
cmp "$tmp/shared.ll" "$tmp/copy.ll"
cmp "$tmp/AttoPair.java" "$tmp/copy.java"
mv "$tmp/copy.java" "$tmp/AttoPair.java"
mv "$tmp/copy.ll" "$tmp/shared.ll"
reject E_BYVAL_ORIGIN 's/pick(1, p, p)/pick(1, copy! absent, p)/'
reject E_BYVAL_ORIGIN 's/pick(1, p, p)/pick(1, p, copy! mut p)/'
reject E_BYVAL_COPY 's/pick(1, p, p)/pick(1, p, copy ! p)/'
reject E_BYVAL_COPY 's/pick(1, p, p)/pick(1, p, copy!! p)/'
for op in 'take! p' 'mut p' 'share! p' 'absent'; do
    reject E_BYVAL_ORIGIN "s/pick(1, p, p)/pick(1, p, $op)/"
done
reject E_BYVAL_ORIGIN 's/return pick(flag, borrow! q, p)/return pick(flag, take! q, p)/'
reject E_BYVAL_ORIGIN 's/+ read_x(q)/+ read_x(absent)/'
reject E_BYVAL_ORIGIN 's/+ q.y + read_x/+ absent.y + read_x/'
reject E_BYVAL_CALLEE 's/return add(p.x, p.y)/return relay(flag, p, q)/'
reject E_BYVAL_CALLEE 's/return n \* n/return square(n)/'
reject E_BYVAL_CALLEE 's/return distance_squared(p)/return missing(p)/'
reject E_BYVAL_CALLEE 's/fnc calculate(Point p)/fnc calculate(Point distance_squared)/;s/return distance_squared(p)/return distance_squared(distance_squared)/'
reject E_BYVAL_CALLEE '$a fnc a1(u64 n): u64 { return a2(n); } fnc a2(u64 n): u64 { return a3(n); } fnc a3(u64 n): u64 { return a1(n); }'
# Keep successful values in u64 range. Include the full signed boundary and
# a flag with identical low 32 bits to one. Predict using unbounded integers.
python3 - "$tmp" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
with (root / "inputs").open("w") as inputs, (root / "expected").open("w") as expected:
    for i in range(256):
        x, y = i * 65537, (255 - i) * 17
        a, b = (1 << 63) + i, i * 7
        for flag in (0, 1, (1 << 32) + 1, (1 << 64) - 1):
            print(flag, x, y, a, b, file=inputs)
            print((a+b if flag == 1 else x+y) + x*x, x+2*y, x*x+y*y, 2*x+5*y,
                  x+y if flag == 1 else a+b, a+2*b+(b if flag == 1 else y), file=expected)
PY
cat > "$tmp/peer.c" <<'C'
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
typedef uint64_t U;
typedef struct { U x,y; } Point;
extern U atto_pair_relay(U,Point,Point);
extern U atto_pair_reverse(U,Point,Point);
extern U atto_pair_mixed(U,Point,Point);
extern U atto_pair_alias_read(Point);
extern U atto_pair_calculate(Point);
extern U atto_pair_weighted(U,Point);
int main(void) {
    U flag;
    Point p,q;
    while (scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64,
                 &flag,&p.x,&p.y,&q.x,&q.y)==5)
        printf("%" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n",
               atto_pair_relay(flag,p,q),atto_pair_alias_read(p),
               atto_pair_calculate(p),atto_pair_weighted(5,p),
               atto_pair_reverse(flag,p,q),atto_pair_mixed(flag,p,q));
    return !feof(stdin);
}
C
cat > "$tmp/Peer.java" <<'JAVA'
import java.io.*;
public class Peer {
    public static void main(String[] args) throws Exception {
        var reader = new BufferedReader(new InputStreamReader(System.in));
        for (String line; (line = reader.readLine()) != null;) {
            long[] v = java.util.Arrays.stream(line.split(" ")).mapToLong(Long::parseUnsignedLong).toArray();
            long x = v[1], y = v[2];
            System.out.println(Long.toUnsignedString(AttoPair.atto_pair_relay(v[0],x,y,v[3],v[4])) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_alias_read(x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_calculate(x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_weighted(5,x,y)) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_reverse(v[0],x,y,v[3],v[4])) + " " +
                Long.toUnsignedString(AttoPair.atto_pair_mixed(v[0],x,y,v[3],v[4])));
        }
    }
}
JAVA
javac -proc:none -d "$tmp" "$tmp/AttoPair.java" "$tmp/Peer.java"
for opt in 0 2; do
    clang -O"$opt" -fno-lto "$tmp/shared.ll" "$tmp/peer.c" -o "$tmp/peer"
    "$tmp/peer" < "$tmp/inputs" > "$tmp/native"
    cmp "$tmp/expected" "$tmp/native"
done
java -Xint -cp "$tmp" Peer < "$tmp/inputs" > "$tmp/jvm"
cmp "$tmp/expected" "$tmp/jvm"
java -cp "$tmp" Peer < "$tmp/inputs" > "$tmp/jit"
cmp "$tmp/expected" "$tmp/jit"
echo "PASS LLVM and JVM: 1024 vectors x 6 results per execution mode, 16 rejected calls per compiler"

# Compare every leaf with an independent caller. Distinct values make field
# transposition, wrong-root selection and lost high bits observable.
for width in 3 4 5 6 7 8; do
    dir="$tmp/w$width"
    mkdir "$dir"
    python3 - "$dir" "$width" <<'PY'
import pathlib, sys
root, width = pathlib.Path(sys.argv[1]), int(sys.argv[2])
left = [100 + i for i in range(width)]
right = [(1 << 63) + 200 + i for i in range(width)]
flags = [0, 1, (1 << 32) + 1]
fields = ' '.join(f'Cell f{i};' for i in range(width))
source = ['define struct Cell as u64 n; end', f'define struct Block as {fields} end']
c = ['#include <stdint.h>', 'typedef uint64_t U;', f'typedef struct {{ U data[{width}]; }} Block;', 'int main(void) {']
java = ['class Wide { public static void main(String[] args) {']
def c_words(values):
    return ','.join(str(x) + 'ULL' for x in values)
c += ['Block p = {{' + c_words(left) + '}}, q = {{' + c_words(right) + '}};']
def jword(x):
    return str(x if x < 1 << 63 else x - (1 << 64)) + 'L'
for i in range(width):
    source += [
        f'fnc probe{i}(u64 flag, rebind byval Block p, Block q): u64 {{',
        'if flag eq 1 do set p <- q; fi',
        f'return read{i}(borrow! q, p); }}',
        f'fnc read{i}(Block a, byval Block b): u64 {{ return b.f{i}.n; }}']
    fn = f'atto_pair_probe{i}'
    c.append(f'extern U {fn}(U,Block,Block);')
    for flag in flags:
        expected = right[i] if flag == 1 else left[i]
        c.append(f'if ({fn}({flag}ULL,p,q) != {expected}ULL) return {i+1};')
        args = ','.join(map(jword, [flag] + left + right))
        java.append(f'if (AttoPair.{fn}({args}) != {jword(expected)}) throw new AssertionError({i});')
(root / 'wide.atto').write_text('\n'.join(source) + '\n')
(root / 'peer.c').write_text('\n'.join(c + ['return 0; }']))
(root / 'Wide.java').write_text('\n'.join(java + ['} }']))
PY
    "$cli" --target=x86_64-unknown-linux-gnu "$dir/wide.atto" > "$dir/wide.ll"
    java -cp "$tmp" Compile "$dir/wide.atto" "$dir/AttoPair.java"
    javac -proc:none -d "$dir" "$dir/AttoPair.java" "$dir/Wide.java"
    for opt in 0 2; do
        clang -O"$opt" -fno-lto "$dir/wide.ll" "$dir/peer.c" -o "$dir/peer"
        "$dir/peer"
    done
    java -Xint -cp "$dir" Wide
    java -cp "$dir" Wide
    echo "PASS nested width $width on LLVM and JVM, all leaves and three guards"
done

source_file=$(dirname "$0")/mixed_signed.atto
reject E_BYVAL_TYPE 's/return read_delta(p)/return read_count(p)/'
reject E_BYVAL_TYPE 's/return read_delta(p)/return flag/'
reject E_BYVAL_TYPE 's/return p.inner.count/return p.inner.delta/'
reject E_BYVAL_TYPE 's/p.inner.delta + q.inner.delta/p.inner.delta + q.inner.count/'
reject E_BYVAL_TYPE 's/echo(p.inner.count)/echo(p.inner.delta)/'
reject E_BYVAL_TYPE 's/p.inner.delta \* q.factor/p.inner.count * q.factor/'
dir="$tmp/signed"
mkdir "$dir"
"$cli" --target=x86_64-unknown-linux-gnu "$source_file" > "$dir/mixed.ll"
java -cp "$tmp" Compile "$source_file" "$dir/AttoPair.java"
cat > "$dir/peer.c" <<'C'
#include <stdint.h>
typedef struct { int64_t delta; uint64_t count; } Cell;
typedef struct { Cell inner; int64_t factor; } Sample;
extern int64_t atto_pair_choose_delta(uint64_t,Sample,Sample);
extern uint64_t atto_pair_echo_count(Sample);
extern int64_t atto_pair_sum_delta(Sample,Sample);
extern int64_t atto_pair_product_delta(Sample,Sample);
int main(void) {
    Sample p={{INT64_MIN,UINT64_MAX},1}, q={{INT64_MAX,9},-3};
    if (atto_pair_choose_delta(1,p,q)!=INT64_MAX ||
        atto_pair_choose_delta(4294967297ULL,p,q)!=INT64_MIN ||
        atto_pair_echo_count(p)!=UINT64_MAX || atto_pair_sum_delta(p,q)!=-1) return 1;
    p.inner.delta=7;
    return atto_pair_product_delta(p,q)!=-21;
}
C
cat > "$dir/Mixed.java" <<'JAVA'
class Mixed {
    public static void main(String[] args) {
        long lo = Long.MIN_VALUE, hi = Long.MAX_VALUE;
        if (AttoPair.atto_pair_choose_delta(1,lo,-1,1,hi,9,-3)!=hi ||
            AttoPair.atto_pair_choose_delta(4294967297L,lo,-1,1,hi,9,-3)!=lo ||
            AttoPair.atto_pair_echo_count(lo,-1,1)!=-1 ||
            AttoPair.atto_pair_sum_delta(lo,-1,1,hi,9,-3)!=-1 ||
            AttoPair.atto_pair_product_delta(7,-1,1,hi,9,-3)!=-21)
            throw new AssertionError("mixed nested layout");
    }
}
JAVA
for opt in 0 2; do
    clang -O"$opt" -fno-lto "$dir/mixed.ll" "$dir/peer.c" -o "$dir/peer"
    "$dir/peer"
done
javac -proc:none -d "$dir" "$dir/AttoPair.java" "$dir/Mixed.java"
java -Xint -cp "$dir" Mixed
java -cp "$dir" Mixed
echo "PASS nested i64/u64 on LLVM and JVM, 5 results per mode, 6 type rejections per compiler"

source_file=$(dirname "$0")/mixed_width.atto
reject E_BYVAL_LAYOUT 's/u32 count;/u64 count;/'
reject E_BYVAL_LAYOUT 's/u64 stamp;/u64 stamp; u32 tail;/'
reject E_BYVAL_LAYOUT 's/u64 stamp;/u32 stamp;/'
reject E_BYVAL_TYPE 's/return p.stamp/return p.reading.count/'
reject E_BYVAL_TYPE 's/return read_count(p)/return read_stamp(p)/'
reject E_BYVAL_TYPE 's/p.reading.delta + q.reading.delta/p.reading.delta + q.reading.count/'
# Swap the two halves and move them behind the stamp. Then extend to
# three eightbytes, forcing all aggregate operands to the native stack.
for shape in low high stack; do
    dir="$tmp/$shape"
    mkdir "$dir"
    python3 - "$source_file" "$shape" "$dir" <<'PY'
from pathlib import Path
import sys
source, shape, root = Path(sys.argv[1]).read_text(), sys.argv[2], Path(sys.argv[3])
fields = ['delta', 'count', 'stamp']
types = dict(delta='int32_t', count='uint32_t', stamp='uint64_t', extra='uint64_t')
if shape != 'low':
    source = source.replace('i32 delta;\n    u32 count;', 'u32 count;\n    i32 delta;')
    source = source.replace('Reading reading;\n    u64 stamp;', 'u64 stamp;\n    Reading reading;')
    fields = ['stamp', 'count', 'delta']
if shape == 'stack':
    source = source.replace('Reading reading;', 'Reading reading; u64 extra;')
    fields.append('extra')
(root / 'input.atto').write_text(source)
c = ['#include <stdint.h>', 'typedef struct { ' + ' '.join(types[f] + ' ' + f + ';' for f in fields) + ' } Sample;',
     'extern int32_t atto_pair_read_delta(Sample);',
     'extern uint32_t atto_pair_read_count(Sample);',
     'extern uint64_t atto_pair_read_stamp(Sample);',
     'extern uint32_t atto_pair_choose_count(uint64_t,Sample,Sample);',
     'extern uint32_t atto_pair_stacked(uint64_t,uint64_t,uint64_t,uint64_t,uint64_t,Sample);',
     'int main(void) {']
j = ['class Check { public static void main(String[] args) {']
def literal(value, bits):
    if value >= (1 << (bits-1)):
        value -= 1 << bits
    return str(value) + ('L' if bits == 64 else '')
for i, delta in enumerate([-2**31, -1, 0, 1, 2**31-1]):
    values = dict(delta=delta, count=2**32-1-i, stamp=2**63+71+i, extra=13)
    args = ','.join(literal(values[f], 64 if f in ('stamp','extra') else 32) for f in fields)
    zero = ','.join('0' for f in fields)
    c.append('Sample p%d={%s};' % (i, ','.join(str(values[f])+('ULL' if f!='delta' else '') for f in fields)))
    for name, prefix, field in [('read_delta','','delta'),('read_count','','count'),
            ('read_stamp','','stamp'),('stacked','1,2,3,4,5,','count'),('choose_count','1,','count')]:
        fn = 'atto_pair_' + name
        cp = '(Sample){0},' if name == 'choose_count' else ''
        jp = zero + ',' if name == 'choose_count' else ''
        c.append(f'if ({fn}({prefix}{cp}p{i}) != p{i}.{field}) return {i+1};')
        expected = literal(values[field],64 if field=='stamp' else 32)
        j.append(f'if (AttoPair.{fn}({prefix}{jp}{args}) != {expected}) throw new AssertionError({i});')
(root / 'peer.c').write_text('\n'.join(c + ['return 0; }']))
(root / 'Check.java').write_text('\n'.join(j + ['} }']))
PY
    "$cli" --target=x86_64-unknown-linux-gnu "$dir/input.atto" > "$dir/input.ll"
    java -cp "$tmp" Compile "$dir/input.atto" "$dir/AttoPair.java"
    for opt in 0 2; do
        clang -O"$opt" -fno-lto "$dir/input.ll" "$dir/peer.c" -o "$dir/peer"
        "$dir/peer"
    done
    javac -proc:none -d "$dir" "$dir/AttoPair.java" "$dir/Check.java"
    java -Xint -cp "$dir" Check
    java -cp "$dir" Check
    echo "PASS mixed width $shape: 25 observations in each of four modes"
done
