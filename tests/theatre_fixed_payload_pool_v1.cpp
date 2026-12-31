#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <limits>
#include <new>

// Standalone single-owner reference; no native runtime or guest integration.
static std::size_t allocations = 0;
void* operator new(std::size_t n) {
    ++allocations;
    if (void* p = std::malloc(n ? n : 1)) return p;
    throw std::bad_alloc();
}
void* operator new[](std::size_t n) { return ::operator new(n); }
void operator delete(void* p) noexcept { std::free(p); }
void operator delete[](void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }
void operator delete[](void* p, std::size_t) noexcept { std::free(p); }

class Pool final {
public:
    struct Ticket { const Pool* owner=nullptr; unsigned slot=0; std::uint64_t epoch=0; };
    static constexpr unsigned slots=2, extent=8, recipients=3;
    Pool()=default;
    Pool(const Pool&)=delete;
    Pool& operator=(const Pool&)=delete;
    bool publish(const std::byte* data, unsigned n, unsigned mask, Ticket& out) noexcept {
        out={};
        if (closed_ || !data || !n || n>extent || !mask || mask>=1u<<recipients) return false;
        for(unsigned i=0;i<slots;++i) {
            auto& s=storage_[i];
            if(s.ready || s.active || s.epoch==std::numeric_limits<std::uint64_t>::max()) continue;
            ++s.epoch; s.size=n; s.ready=mask;
            std::memcpy(s.bytes.data(),data,n);
            out={this,i,s.epoch}; return true;
        }
        return false;
    }
    bool claim(Ticket t,unsigned r) noexcept {
        auto* s=lookup(t,r);
        if(closed_ || !s || !(s->ready&(1u<<r))) return false;
        s->ready&=~(1u<<r); s->active|=1u<<r; return true;
    }
    bool read(Ticket t,unsigned r,unsigned offset,std::byte& out) noexcept {
        auto* s=lookup(t,r);
        if(!s || !(s->active&(1u<<r)) || offset>=s->size) return false;
        out=s->bytes[offset]; return true;
    }
    bool finish(Ticket t,unsigned r) noexcept {
        auto* s=lookup(t,r);
        if(!s || !(s->active&(1u<<r))) return false;
        s->active&=~(1u<<r); retire(*s); return true;
    }
    void close() noexcept {
        closed_=true;
        for(auto& s:storage_) { s.ready=0; retire(s); }
    }
    unsigned live_bytes() const noexcept {
        unsigned n=0; for(const auto& s:storage_) n+=s.size; return n;
    }
private:
    struct Slot { std::array<std::byte,extent> bytes{}; std::uint64_t epoch=0; unsigned size=0,ready=0,active=0; };
    std::array<Slot,slots> storage_{};
    bool closed_=false;
    Slot* lookup(Ticket t,unsigned r) noexcept {
        if(t.owner!=this || t.slot>=slots || r>=recipients || !t.epoch) return nullptr;
        auto& s=storage_[t.slot]; return s.epoch==t.epoch && s.size ? &s : nullptr;
    }
    static void retire(Slot& s) noexcept {
        if(!(s.ready|s.active)) { s.bytes.fill(std::byte{0}); s.size=0; }
    }
};
static void check(bool b) { if(!b) std::abort(); }
int main() {
    const std::array<std::byte,8> bytes{std::byte{1},std::byte{2},std::byte{3}};
    std::size_t count=0;
    for(unsigned round=0;round<4096;++round) {
        Pool p,foreign; Pool::Ticket a,b,c,f;
        const auto before=allocations;
        check(p.publish(bytes.data(),3,7,a));
        check(p.publish(bytes.data(),8,1,b));
        check(foreign.publish(bytes.data(),1,1,f));
        check(!p.publish(bytes.data(),1,1,c) && !c.owner);
        check(p.live_bytes()==11 && !p.claim(f,0));
        check(p.claim(a,0) && p.claim(a,1) && !p.claim(a,0));
        std::byte value{};
        check(p.read(a,0,2,value) && value==std::byte{3});
        check(!p.read(a,0,3,value) && !p.read(a,2,0,value));
        check(p.finish(a,0) && !p.finish(a,0) && p.live_bytes()==11);
        check(p.claim(a,2) && p.finish(a,2) && p.live_bytes()==11);
        check(p.finish(a,1) && p.live_bytes()==8);
        check(p.publish(bytes.data(),2,3,c) && c.slot==a.slot && c.epoch!=a.epoch);
        check(!p.claim(a,0) && !p.finish(a,1));
        check(p.claim(c,0)); p.close(); p.close();
        check(p.live_bytes()==2 && !p.claim(c,1));
        check(p.read(c,0,1,value) && value==std::byte{2});
        check(p.finish(c,0) && p.live_bytes()==0);
        check(!p.publish(bytes.data(),1,1,a));
        check(allocations==before); ++count;
    }
    std::cout << "FIXED_PAYLOAD_POOL_PASS cycles=" << count << " ordinary_new_calls_in_cycles=0\n";
}
