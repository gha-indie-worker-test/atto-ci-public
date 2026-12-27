# Signed range host reference V1

Stacked on #1065. Reference tests only, not Atto compiler qualification.
Generate a corpus with node generate.mjs > cases.txt. Its SHA256 must equal 724b34e7d6d80e0003f47e9da1f8c4877eba1772289d8f01ec9b33702c1bc39f. 16 boundary values cubed plus 10,000 deterministic xorshift cases.

Run:
```sh
gcc -std=c11 -O2 -Wall -Wextra -Werror -fsanitize=undefined range.c -o range-gcc
clang -std=c11 -O2 -Wall -Wextra -Werror -fsanitize=undefined range.c -o range-clang
javac -Xlint:all -Werror Range.java
./range-gcc < cases.txt
./range-clang < cases.txt
java Range < cases.txt
node range.mjs < cases.txt
```

Executed locally on GCC 14.2, Clang 17, OpenJDK 21.0.12, Node 22.16.0. All four outputs matched exactly: cases=14096 mutation_missing_guard=4717 mutation_exclusive=136 mutation_unsigned=3732. Both correct implementations checked on each case. Require exact output and corpus hash; probes alone only check nonzero count and mutation hits. No production parser, allocation, JIT or AOT claim. Hosted execution of these new sources pending.
