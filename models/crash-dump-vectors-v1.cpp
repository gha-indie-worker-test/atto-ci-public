// Host-only differential corpus. Include the pinned candidate implementation.
#define main candidate_test_main
#include "crash-dump-reference-v1.cpp"
#undef main
#include <iostream>
#include <iomanip>
#include <vector>
static void emit(const Byte* p, std::size_t n, const Build& b, Status want) {
    Evidence e{7,9};
    const auto s=decode(p,n,b,e);
    if(s!=want || (s!=Status::complete && (e.actor!=7 || e.generation!=9))) std::abort();
    std::cout << static_cast<int>(s) << ' ' << e.actor << ' ' << e.generation << ' ';
    for(std::size_t i=0;i<n;++i) std::cout << std::hex << std::setw(2) << std::setfill('0') << unsigned(p[i]);
    std::cout << std::dec << '\n';
}
int main(){
    Build b{};for(std::size_t i=0;i<b.size();++i)b[i]=static_cast<Byte>(i+1);
    const std::array<std::uint64_t,7> values{0,1,42,0xffffffffull,0x100000000ull,0x8000000000000000ull,0xffffffffffffffffull};
    for(auto a:values)for(auto g:values){auto d=encode(b,{a,g});emit(d.data(),N,b,Status::complete);}
    auto d=encode(b,{42,99});
    for(std::size_t n=0;n<N;++n)emit(d.data(),n,b,Status::incomplete);
    for(std::size_t i=0;i<N;++i)for(unsigned bit=0;bit<8;++bit){auto m=d;m[i]^=static_cast<Byte>(1u<<bit);emit(m.data(),N,b,Status::rejected);}
    for(unsigned v=0;v<256;++v){if(v==1)continue;auto m=d;m[4]=static_cast<Byte>(v);seal(m);emit(m.data(),N,b,Status::rejected);}
    for(unsigned v=0;v<65536;++v){if(v==8)continue;auto m=d;put(m.data()+H+1,v,2);put(m.data()+H+11,crc(m.data()+H,11),4);seal(m);emit(m.data(),N,b,Status::rejected);}
    auto w=b;w[0]^=1;auto m=encode(w,{42,99});emit(m.data(),N,b,Status::wrong_build);
    std::array<Byte,N+1> extra{};std::copy(d.begin(),d.end(),extra.begin());emit(extra.data(),extra.size(),b,Status::rejected);
}
