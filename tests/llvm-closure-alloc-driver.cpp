#include <cstdio>
extern "C" int atto_llvm_entry();
int atto_guest_entry(){
 if(atto_llvm_entry()!=42)return 1;
 std::puts("42");return 0;
}
