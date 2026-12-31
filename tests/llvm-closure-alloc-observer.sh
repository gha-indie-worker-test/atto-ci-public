set -euo pipefail
compiler=$(realpath "$1"); corpus=$(realpath "$2"); harness=$(realpath "$3")
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
test "$(uname -m)" = x86_64
test "$(git hash-object "$corpus/manifest.json")" = ab88f7d3dae1b64e5396a206ceccec4d70dba3d6
wraps=(-Wl,--wrap=malloc -Wl,--wrap=calloc -Wl,--wrap=realloc -Wl,--wrap=aligned_alloc -Wl,--wrap=posix_memalign -Wl,--wrap=_Znwm -Wl,--wrap=_Znam -Wl,--wrap=_ZnwmSt11align_val_t -Wl,--wrap=_ZnamSt11align_val_t)
cat > "$work/control.cpp" <<'CPP'
#include <cstdlib>
#include <cstdio>
#include <new>
int atto_guest_entry(){
 void* p=std::malloc(32);if(!p)return 1;
 void* q=::operator new(32);::operator delete(q);std::free(p);std::puts("42");return 0;
}
CPP
for cxx in g++ clang++; do
 "$cxx" -O0 -std=c++20 -c "$work/control.cpp" -o "$work/control.o"
 "$cxx" -std=c++20 "$harness/forge-closure-alloc-observer.cpp" "$work/control.o" "${wraps[@]}" -o "$work/control"
 test "$("$work/control" 2)" = $'42\nDIRECT_ALLOC_CALLS=2'
 if "$work/control" 0; then exit 1; fi
done
node -e 'const m=require(process.argv[1]);if(m.fixtures.length!==14)process.exit(1);for(const f of m.fixtures){if(!/^[a-z][a-z0-9-]*$/.test(f.id)||!/^[0-9a-f]{40}$/.test(f.git_blob))process.exit(2);console.log(f.id,f.git_blob,f.expected.compile)}' "$corpus/manifest.json" > "$work/manifest"
positive=0; negative=0; linked=0
while read -r id hash expected; do
 file="$corpus/$id.atto";test "$(git hash-object "$file")" = "$hash"
 status=0; "$compiler" "$file" > "$work/guest.ll" 2> "$work/error" || status=$?
 if [[ "$expected" == reject ]]; then
   test "$status" = 1; test ! -s "$work/guest.ll";test -s "$work/error";negative=$((negative+1));continue
 fi
 test "$status" = 0;test -s "$work/guest.ll";test ! -s "$work/error"
 # Check the actual main ABI before renaming the exported symbol. Do not edit IR.
 grep -E '^define (dso_local )?i32 @main\(\)' "$work/guest.ll"
 for opt in 0 2; do
   clang-18 -O"$opt" -x ir -c "$work/guest.ll" -o "$work/original.o"
   objcopy --redefine-sym main=atto_llvm_entry "$work/original.o" "$work/guest.o"
   nm -u "$work/guest.o" > "$work/undefined";cat "$work/undefined"
   # Fail closed on unexpected externals, including custom allocation routes.
   test ! -s "$work/undefined"
   for cxx in g++ clang++; do
     "$cxx" -std=c++20 -O2 "$harness/forge-closure-alloc-observer.cpp" "$harness/llvm-closure-alloc-driver.cpp" "$work/guest.o" "${wraps[@]}" -o "$work/guest"
     test "$("$work/guest" 0)" = $'42\nDIRECT_ALLOC_CALLS=0'
     echo "LLVM_OBJECT_ALLOC_PASS $id O$opt $cxx"
     sha256sum "$work/guest.ll" "$work/original.o" "$work/guest.o" "$work/guest";linked=$((linked+1))
   done
 done
 positive=$((positive+1))
done < "$work/manifest"
test "$positive" = 6;test "$negative" = 8;test "$linked" = 24
echo "LLVM_CLOSURE_OBJECT_ALLOC_PASS positives=$positive negatives=$negative linked=$linked controls=2"
