#!/bin/sh
# Host ABI witness only. No Atto compiler or guest is exercised.
set -eu
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) ;;
  *) echo "UNSUPPORTED: Linux x86-64 required" >&2; exit 77 ;;
esac
cc=${CC:-gcc}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
cat > caller.c <<'C'
#include <stdint.h>
#include <stddef.h>
typedef uint64_t U;
typedef struct { U x, y; } Pair;
_Static_assert(sizeof(Pair)==16 && offsetof(Pair,y)==8 && _Alignof(Pair)==8, "layout");
extern U direct_pair(Pair);
extern U stack_pair(U,U,U,U,U,Pair);
extern U __attribute__((ms_abi)) indirect_pair(Pair);
int main(void) {
    Pair p = {UINT64_C(0x1234567813572468), UINT64_C(0x8765432124681357)};
    if (!direct_pair(p)) return 1;
    if (!stack_pair(1,2,3,4,5,p)) return 2;
    if (!indirect_pair(p)) return 3;
    return 0;
}
C
cat > observe.S <<'ASM'
.text
.globl direct_pair, stack_pair, indirect_pair
# At entry, before any prologue, observe the actual argument locations.
direct_pair:
    mov %rdi, %r10
    mov %rsi, %r11
    jmp check
stack_pair:
    mov 8(%rsp), %r10
    mov 16(%rsp), %r11
    jmp check
indirect_pair:
    # Microsoft x64 passes the address of the 16-byte argument.
    mov (%rcx), %r10
    mov 8(%rcx), %r11
check:
    movabs $0x1234567813572468, %rax
    cmp %rax, %r10
    jne fail
    movabs $0x8765432124681357, %rax
    cmp %rax, %r11
    jne fail
    mov $1, %eax
    ret
fail:
    xor %eax, %eax
    ret
.section .note.GNU-stack,"",@progbits
ASM
"$cc" -c observe.S -o observe.o
for opt in 0 2; do
    "$cc" -std=c11 -Wall -Wextra -Werror -O"$opt" -fno-lto -c caller.c -o caller.o
    "$cc" -fno-lto caller.o observe.o -o witness
    ./witness
    echo "PASS -O$opt host ABI only: SysV registers, SysV stack, ms_abi indirect"
done
