// Native host-only deterministic fixed-pool baseline; no timing claims.
#include <array>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <limits>
#include <optional>
#include <cstddef>

template<std::size_t Size, std::size_t Count> class Pool {
public:
    struct Handle { const Pool* owner; std::size_t slot; std::uint32_t generation; };
private:
    struct Cell { std::array<unsigned char,Size> bytes{}; std::uint32_t generation=0; bool live=false; };
    std::array<Cell,Count> cells{};
    std::array<std::size_t,Count> free{};
    std::size_t available=Count, live=0;
public:
    Pool(){for(std::size_t i=0;i<Count;++i)free[i]=Count-1-i;}
    Pool(const Pool&)=delete; Pool& operator=(const Pool&)=delete;
    std::optional<Handle> allocate(){
        if(!available)return {};
        auto i=free[--available]; auto& c=cells[i];
        assert(!c.live && c.generation<std::numeric_limits<std::uint32_t>::max());
        ++c.generation;c.live=true;++live;return Handle{this,i,c.generation};
    }
    bool valid(Handle h) const{return h.owner==this&&h.slot<Count&&cells[h.slot].live&&cells[h.slot].generation==h.generation;}
    bool write(Handle h,unsigned char value){if(!valid(h))return false;cells[h.slot].bytes.fill(value);return true;}
    std::optional<unsigned char> read(Handle h) const{if(!valid(h))return {};return cells[h.slot].bytes[0];}
    bool release(Handle h){
        if(!valid(h))return false;
        auto& c=cells[h.slot];c.bytes.fill(0);c.live=false;--live;
        if(c.generation<std::numeric_limits<std::uint32_t>::max())free[available++]=h.slot;
        return true;
    }
    std::size_t live_count() const{return live;}
    std::size_t free_count() const{return available;}
};
template<std::size_t Size> void exercise(){
    Pool<Size,65> p;
    auto persistent=p.allocate().value();assert(p.write(persistent,123));
    { Pool<Size,65> peer; auto foreign=peer.allocate().value();
      assert(!p.read(foreign));assert(!p.release(foreign));assert(!peer.write(persistent,9));
      assert(peer.release(foreign)); }
    std::size_t churn=0;
    for(unsigned turn=0;turn<1000;++turn){
        std::array<typename Pool<Size,65>::Handle,64> h{};
        for(auto& x:h){x=p.allocate().value();assert(p.read(x)==0);assert(p.write(x,42));++churn;}
        assert(!p.allocate());assert(p.live_count()==65&&p.free_count()==0);
        for(auto x:h){assert(p.read(x)==42);assert(p.release(x));assert(!p.release(x));assert(!p.read(x));}
        auto next=p.allocate().value();assert(next.slot==h.back().slot);assert(next.generation!=h.back().generation);
        assert(!p.write(h.back(),9));assert(p.read(next)==0);assert(p.release(next));
        assert(p.read(persistent)==123);assert(p.live_count()==1&&p.free_count()==64);
    }
    assert(p.release(persistent));assert(p.live_count()==0&&p.free_count()==65);
    std::cout<<"pool,"<<Size<<",churn="<<churn<<",reuse_probes=1000,capacity=65,pool_object_bytes="<<sizeof(p)<<'\n';
}
int main(){exercise<32>();exercise<128>();}
