#include <cstdint>
#include <cstdio>
extern "C" std::int32_t oreslang_scalar_entry(std::int64_t,std::int64_t,std::int64_t,std::int64_t,std::int64_t*);
int atto_guest_entry(){
 std::int64_t value=-1;
 const auto status=oreslang_scalar_entry(0,0,0,0,&value);
 if(status!=0||value!=42)return 1;
 std::printf("%lld\n",static_cast<long long>(value));return 0;
}
