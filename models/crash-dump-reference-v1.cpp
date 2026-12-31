// Host-only candidate wire format; not an adopted ABI or authenticated receipt.
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <algorithm>
#include <cerrno>
#include <unistd.h>
#include <sys/wait.h>
using Byte = std::uint8_t;
constexpr std::size_t H=40, S=15, F=8, N=H+2*S+F;
using Dump=std::array<Byte,N>;
using Build=std::array<Byte,32>;
struct Evidence { std::uint64_t actor, generation; };
static std::uint32_t crc(const Byte* p,std::size_t n) {
    std::uint32_t c=0xffffffffu;
    for(std::size_t i=0;i<n;++i){c^=p[i];for(unsigned b=0;b<8;++b)c=(c>>1)^((c&1u)?0xedb88320u:0u);}
    return ~c;
}
static void put(Byte* p,std::uint64_t x,unsigned n){for(unsigned i=0;i<n;++i){p[i]=static_cast<Byte>(x);x>>=8;}}
static std::uint64_t get(const Byte* p,unsigned n){std::uint64_t x=0;for(unsigned i=0;i<n;++i)x|=std::uint64_t(p[i])<<(8*i);return x;}
static void seal(Dump& d){put(d.data()+N-4,crc(d.data(),N-4),4);}
static void section(Dump& d,std::size_t o,Byte kind,std::uint64_t value){d[o]=kind;put(d.data()+o+1,8,2);put(d.data()+o+3,value,8);put(d.data()+o+11,crc(d.data()+o,11),4);}
static Dump encode(const Build& build,Evidence e){
    Dump d{};d[0]='A';d[1]='T';d[2]='D';d[3]='1';d[4]=1;d[5]=2;
    std::copy(build.begin(),build.end(),d.begin()+8);
    section(d,H,1,e.actor);section(d,H+S,2,e.generation);
    d[N-F]='D';d[N-F+1]='O';d[N-F+2]='N';d[N-F+3]='E';seal(d);return d;
}
enum class Status { incomplete, rejected, wrong_build, complete };
static Status decode(const Byte* p,std::size_t n,const Build& expected,Evidence& out){
    if(n<N)return Status::incomplete;
    if(n!=N||!p)return Status::rejected;
    if(p[0]!='A'||p[1]!='T'||p[2]!='D'||p[3]!='1'||p[4]!=1||p[5]!=2||p[6]||p[7])return Status::rejected;
    for(std::size_t j=0;j<2;++j){const auto o=H+j*S;if(p[o]!=j+1||get(p+o+1,2)!=8||get(p+o+11,4)!=crc(p+o,11))return Status::rejected;}
    if(p[N-F]!='D'||p[N-F+1]!='O'||p[N-F+2]!='N'||p[N-F+3]!='E'||get(p+N-4,4)!=crc(p,N-4))return Status::rejected;
    if(!std::equal(expected.begin(),expected.end(),p+8))return Status::wrong_build;
    out={get(p+H+3,8),get(p+H+S+3,8)};return Status::complete;
}
static unsigned checks=0;
static void require(bool ok){++checks;if(!ok)std::abort();}
static void reject(const Dump& d,std::size_t n,const Build& b,Status s){Evidence e{7,9};require(decode(d.data(),n,b,e)==s);require(e.actor==7&&e.generation==9);}
static void crash_prefix(const Dump& d,std::size_t prefix,const Build& b){
    int fd[2];require(pipe(fd)==0);const pid_t child=fork();require(child>=0);
    if(child==0){close(fd[0]);std::size_t off=0;while(off<prefix){const auto w=write(fd[1],d.data()+off,prefix-off);if(w<0&&errno==EINTR)continue;if(w<=0)_exit(2);off+=static_cast<std::size_t>(w);}_exit(42);}
    close(fd[1]);Dump received{};std::size_t n=0;while(n<N){const auto r=read(fd[0],received.data()+n,N-n);if(r<0&&errno==EINTR)continue;require(r>=0);if(!r)break;n+=static_cast<std::size_t>(r);}close(fd[0]);int status=0;require(waitpid(child,&status,0)==child&&WIFEXITED(status)&&WEXITSTATUS(status)==42);require(n==prefix);
    if(prefix<N)reject(received,n,b,Status::incomplete);else{Evidence e{};require(decode(received.data(),n,b,e)==Status::complete&&e.actor==42&&e.generation==99);}
}
int main(){
    Build b{};for(std::size_t i=0;i<b.size();++i)b[i]=static_cast<Byte>(i+1);const auto d=encode(b,{42,99});Evidence e{};require(decode(d.data(),d.size(),b,e)==Status::complete&&e.actor==42&&e.generation==99);
    for(std::size_t n=0;n<N;++n)reject(d,n,b,Status::incomplete);
    reject(d,N+1,b,Status::rejected);auto wrong=b;wrong[0]^=1;reject(d,N,wrong,Status::wrong_build);
    for(std::size_t i=0;i<N;++i)for(unsigned bit=0;bit<8;++bit){auto m=d;m[i]^=static_cast<Byte>(1u<<bit);reject(m,N,b,Status::rejected);}
    for(unsigned len=0;len<=65535;++len){if(len==8)continue;auto m=d;put(m.data()+H+1,len,2);put(m.data()+H+11,crc(m.data()+H,11),4);seal(m);reject(m,N,b,Status::rejected);}
    for(unsigned kind=0;kind<256;++kind){if(kind==2)continue;auto m=d;m[H+S]=static_cast<Byte>(kind);put(m.data()+H+S+11,crc(m.data()+H+S,11),4);seal(m);reject(m,N,b,Status::rejected);}
    for(unsigned version=0;version<256;++version){if(version==1)continue;auto m=d;m[4]=static_cast<Byte>(version);seal(m);reject(m,N,b,Status::rejected);}
    for(std::size_t n=0;n<=N;++n)crash_prefix(d,n,b);
    std::printf("%u checks passed; %zu subprocess prefixes; %zu bit flips\n",checks,N+1,N*8);
}
