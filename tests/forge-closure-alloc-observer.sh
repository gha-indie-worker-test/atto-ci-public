#!/usr/bin/env bash
set -euo pipefail
# Usage: script compiler forge-source corpus-dir
compiler=$(realpath "$1"); source=$(realpath "$2"); corpus=$(realpath "$3")
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
test "$(uname -m)" = x86_64
test "$(git hash-object "$corpus/manifest.json")" = ab88f7d3dae1b64e5396a206ceccec4d70dba3d6
wraps=(-Wl,--wrap=malloc -Wl,--wrap=calloc -Wl,--wrap=realloc -Wl,--wrap=aligned_alloc -Wl,--wrap=posix_memalign -Wl,--wrap=_Znwm -Wl,--wrap=_Znam -Wl,--wrap=_ZnwmSt11align_val_t -Wl,--wrap=_ZnamSt11align_val_t)
ids=(wrapped-scalar bullet-scalar wrapped-nullary bullet-block wrapped-capture bullet-capture)
hashes=(950272fa4c351370f26e87f5cbb7f74373e2dfee 6ca376ec559ffbecf7605b76a844d6c5e1f7f353 4ec61e74ed4a204a951478f1bead1b5e02a42995 b5313169164f6876e378eebcb46ccf0e2ad75ae2 a0500246abb6eee950714f264be8db6ef8d26d06 7df1cac888abf6bf42090b945791bdc1963adcc1)
cat > "$work/control.cpp" <<'CPP'
#include <cstdlib>
#include <cstdio>
#include <new>
int atto_guest_entry(){
  // Separate object, O0 and explicit calls; detects both allocator families.
  void* p=std::malloc(32); if(!p)return 1;
  void* q=::operator new(32);
  ::operator delete(q); std::free(p);
  std::puts("42");return 0;
}
CPP
count=0
for cxx in g++ clang++; do
  "$cxx" -std=c++20 -O0 -c "$work/control.cpp" -o "$work/control.o"
  "$cxx" -std=c++20 "$root/forge-closure-alloc-observer.cpp" "$work/control.o" "${wraps[@]}" -o "$work/control"
  test "$("$work/control" 2)" = $'42\nDIRECT_ALLOC_CALLS=2'
  if "$work/control" 0; then echo 'observer failed positive control' >&2; exit 1; fi
  for opt in 0 2; do
    for i in "${!ids[@]}"; do
      id="${ids[$i]}"; f="$corpus/$id.atto"
      test "$(git hash-object "$f")" = "${hashes[$i]}"
      rm -f "$work/guest.cpp"
      "$compiler" "$f" -o "$work/guest.cpp"
      "$cxx" -std=c++20 "-O$opt" -Dmain=atto_guest_entry -I "$source/include" -c "$work/guest.cpp" -o "$work/guest.o"
      # Record unresolved symbols; forbid unobserved direct allocation families.
      nm -u "$work/guest.o" > "$work/undefined"
      cat "$work/undefined"
      if grep -E ' (mmap|mmap64|sbrk|brk|memalign|valloc|pvalloc|strdup|strndup|asprintf|_Zn[aw]m.*nothrow)' "$work/undefined"; then exit 1; fi
      "$cxx" -std=c++20 "-O$opt" "$root/forge-closure-alloc-observer.cpp" "$work/guest.o" "${wraps[@]}" -o "$work/guest"
      test "$("$work/guest" 0)" = $'42\nDIRECT_ALLOC_CALLS=0'
      echo "FORGE_DIRECT_ALLOC_PASS $cxx O$opt $id"
      sha256sum "$work/guest.cpp" "$work/guest.o" "$work/guest"
      count=$((count+1))
    done
  done
done
test "$count" = 24
echo "FORGE_CLOSURE_ALLOC_PASS variants=$count controls=2"
