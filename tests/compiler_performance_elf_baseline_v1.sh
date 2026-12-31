#!/usr/bin/env bash
# Linux ELF C ABI baseline only; not Atto compiler evidence.
set -euo pipefail
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
printf 'int value(void);\n' > api.h
printf '#include "api.h"\nint value(void){return 42;}\n' > lib.c
printf '#include "api.h"\n#include <stdio.h>\nint main(void){printf("%%d\\n",value());}\n' > main.c
cc -fPIC -shared -Wl,-soname,libvalue.so -o libvalue.so lib.c
cc main.c -L. -lvalue -Wl,-rpath,'$ORIGIN' -o consumer
before=$(sha256sum consumer)
test "$(./consumer)" = 42
printf '#include "api.h"\nint value(void){return 43;}\n' > lib.c
cc -fPIC -shared -Wl,-soname,libvalue.so -o libvalue.next.so lib.c
mv libvalue.next.so libvalue.so
test "$(sha256sum consumer)" = "$before"
test "$(./consumer)" = 43
echo 'PASS: ELF C ABI replacement baseline; not Atto parity'
