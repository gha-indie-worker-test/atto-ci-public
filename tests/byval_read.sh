#!/bin/sh
set -eu
[ "$(uname -sm)" = "Linux x86_64" ] || exit 77
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
"${CXX:-g++}" -std=c++17 -Wall -Wextra -Werror "$here/byval_read.cpp" -o demo
src="$here/byval_read.atto"
reject() {
    status=0
    ./demo "$1" > bad.ll 2>err || status=$?
    [ "$status" = 2 ] && [ ! -s bad.ll ] && grep -Fq "$2" err || exit 1
}
for target in ms64 unknown; do reject "$target" "indirect or unverified" < "$src"; done
for marker in mut mut! 'take!' byval; do
    sed "s/byval Point/byval $marker Point/" "$src" | reject sysv64 "expected Point"
done
sed 's/byval Point/byref Point/' "$src" | reject sysv64 "expected byval"
sed 's/return p.y/set p.y += 1; return p.y/' "$src" | reject sysv64 "expected return"
sed 's/return p.y/return p.x/' "$src" | reject sysv64 "expected y"
(cat "$src"; echo extra) | reject sysv64 'trailing tokens'
sed "s/u64 e, //" "$src" | reject sysv64 "caller signature mismatch"
echo 'PASS 11 demo rejections with empty IR'
./demo sysv64 < "$src" > read.ll
cat > caller.c <<'C'
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
typedef uint64_t U;
typedef struct { U x,y; } Point;
_Static_assert(sizeof(Point)==16 && offsetof(Point,y)==8 && _Alignof(Point)==8, "layout");
extern U read_x(Point);
extern U read_y(U,U,U,U,U,Point);
int main(void) {
    Point p={4,9};
    U x=read_x(p), y=read_y(1,2,3,4,5,p);
    if (x!=4 || y!=9 || p.x!=4 || p.y!=9) return 1;
    puts("Point(4,9): read_x = 4, read_y = 9, caller still (4,9)");
    p=(Point){0x1234567876543210ULL,0xfedcba9876543210ULL};
    return read_x(p)!=p.x || read_y(1,2,3,4,5,p)!=p.y;
}
C
for opt in 0 2; do
    "${LLC:-llc}" -O"$opt" read.ll -filetype=obj -relocation-model=pic -o read.o
    "${CC:-gcc}" -O"$opt" -fno-lto caller.c read.o -o caller
    ./caller
    objdump -d read.o
done
