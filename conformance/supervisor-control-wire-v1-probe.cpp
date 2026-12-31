// Standalone C++17 host reference; fixed storage in codec, no authority.
#include <array>
#include <cstdint>
#include <cstddef>
#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
#include <stdexcept>

using Id = std::array<std::uint8_t,16>;
struct Notice {
    Id child{}, parent{};
    std::uint64_t child_gen=0, parent_gen=0, sequence=0;
    std::uint8_t reason=0;
    bool valid() const noexcept {
        const Id zero{};
        return child!=zero && parent!=zero && child!=parent && child_gen &&
            parent_gen && sequence && reason>=1 && reason<=4;
    }
    bool operator==(const Notice& o) const noexcept {
        return child==o.child && parent==o.parent && child_gen==o.child_gen &&
            parent_gen==o.parent_gen && sequence==o.sequence && reason==o.reason;
    }
};
struct Reader {
    const std::uint8_t* p; std::size_t n, i=0;
    bool get(std::uint8_t& v) noexcept { if(i>=n)return false; v=p[i++]; return true; }
    bool tag(std::uint8_t t) noexcept { std::uint8_t v; return get(v)&&v==t; }
    bool id(Id& x) noexcept {
        if(!tag(196)||!tag(16))return false;
        for(auto& b:x)if(!get(b))return false;
        return true;
    }
    bool uint(std::uint64_t& x) noexcept {
        std::uint8_t m;
        if(!get(m))return false;
        if(m>0&&m<128){x=m;return true;}
        unsigned width=0; std::uint64_t min=0;
        switch(m){case 204:width=1;min=128;break;case 205:width=2;min=256;break;
            case 206:width=4;min=65536;break;case 207:width=8;min=4294967296ULL;break;
            default:return false;}
        x=0;
        while(width--){std::uint8_t b;if(!get(b))return false;x=(x<<8)|b;}
        return x>=min;
    }
};
static bool decode(const std::uint8_t* p,std::size_t n,Notice& out) noexcept {
    if(!p||n<43||n>67)return false;
    Reader r{p,n}; Notice v{};
    if(!r.tag(152)||!r.tag(1)||!r.tag(1)||!r.id(v.child)||!r.uint(v.child_gen)||
       !r.id(v.parent)||!r.uint(v.parent_gen)||!r.uint(v.sequence)||!r.get(v.reason)||
       r.i!=n||!v.valid())return false;
    out=v;return true;
}
struct Wire { std::array<std::uint8_t,67> b{}; std::size_t n=0; };
static bool encode(const Notice& v,Wire& out) noexcept {
    if(!v.valid())return false;
    Wire w{};
    auto put=[&](std::uint8_t b){w.b[w.n++]=b;};
    auto id=[&](const Id& x){put(196);put(16);for(auto b:x)put(b);};
    auto uint=[&](std::uint64_t x){
        if(x<128){put(static_cast<std::uint8_t>(x));return;}
        unsigned n=x<256?1:x<65536?2:x<4294967296ULL?4:8;
        put(n==1?204:n==2?205:n==4?206:207);
        for(unsigned i=n;i>0;--i)put(static_cast<std::uint8_t>(x>>(8*(i-1))));
    };
    put(152);put(1);put(1);id(v.child);uint(v.child_gen);id(v.parent);
    uint(v.parent_gen);uint(v.sequence);put(v.reason);out=w;return true;
}
// Fixture harness only; not part of the bounded codec.
static std::vector<std::uint8_t> unhex(const std::string& h) {
    if(h.size()%2)throw std::runtime_error("odd hex");
    auto nib=[](char c)->unsigned {
        if(c>='0'&&c<='9')return static_cast<unsigned>(c-'0');
        if(c>='a'&&c<='f')return static_cast<unsigned>(c-'a'+10);
        throw std::runtime_error("hex");
    };
    std::vector<std::uint8_t> b;
    for(std::size_t i=0;i<h.size();i+=2)b.push_back(static_cast<std::uint8_t>((nib(h[i])<<4)|nib(h[i+1])));
    return b;
}
static Id parse_id(const std::string& h){
    auto b=unhex(h);if(b.size()!=16)throw std::runtime_error("fixture id");
    Id id{};std::copy(b.begin(),b.end(),id.begin());return id;
}
int main(){
    std::size_t accepted=0,rejected=0;
    for(std::string line;std::getline(std::cin,line);){
        std::vector<std::string> p;std::size_t start=0;
        for(;;){auto end=line.find('\t',start);p.push_back(line.substr(start,end-start));if(end==std::string::npos)break;start=end+1;}
        if(p.size()<2)throw std::runtime_error("fixture");
        const auto raw=unhex(p[1]);Notice got{};
        if(p[0]=="R"&&p.size()==2){
            Notice sentinel{};sentinel.sequence=7;got=sentinel;
            if(decode(raw.data(),raw.size(),got)||!(got==sentinel))throw std::runtime_error("invalid accepted or output modified");
            ++rejected;continue;
        }
        if(p[0]!="A"||p.size()!=8)throw std::runtime_error("fixture");
        Notice expected{parse_id(p[2]),parse_id(p[4]),std::stoull(p[3]),std::stoull(p[5]),std::stoull(p[6]),static_cast<std::uint8_t>(std::stoul(p[7]))};
        Wire wire{};
        if(!decode(raw.data(),raw.size(),got)||!(got==expected)||!encode(expected,wire)||
           wire.n!=raw.size()||!std::equal(raw.begin(),raw.end(),wire.b.begin()))
            throw std::runtime_error("wire mismatch "+p[1]);
        ++accepted;
    }
    if(accepted<12||rejected<12)throw std::runtime_error("incomplete corpus");
    std::cout<<"CPP_HOST_REFERENCE_ONLY accepted="<<accepted<<" rejected="<<rejected<<"\n";
}
