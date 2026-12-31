// Host-only witness. Owners must not be concurrently accessed or outlive Ledger.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <type_traits>
#include <utility>
class Ledger {
    using W=std::uint64_t;
    static constexpr unsigned limit=(1u<<20)-1;
    struct State { unsigned domain=1,epoch=0,phase=0,issued=0,pins=0; bool closed=false,revoked=false; };
    static constexpr W pack(State s){return W(s.domain)|(W(s.epoch)<<20)|(W(s.phase)<<40)|(W(s.closed)<<42)|(W(s.revoked)<<43)|(W(s.issued)<<44)|(W(s.pins)<<52);}
    static constexpr State unpack(W w){return {unsigned(w&limit),unsigned((w>>20)&limit),unsigned((w>>40)&3),unsigned((w>>44)&255),unsigned((w>>52)&255),bool((w>>42)&1),bool((w>>43)&1)};}
    static void require(bool ok){if(!ok)std::abort();}
    std::atomic<W> word{pack(State{})};
    std::array<W,8> data{};
    template<class F> bool change(F f) noexcept {
        W old=word.load(std::memory_order_acquire);
        for(;;){State s=unpack(old);if(!f(s))return false;if(word.compare_exchange_weak(old,pack(s),std::memory_order_acq_rel,std::memory_order_acquire))return true;}
    }
    bool release(unsigned i) noexcept {return change([&](State& s){if(s.phase!=2||!(s.pins&(1u<<i)))return false;s.pins&=~(1u<<i);return true;});}
public:
    class Pin {
        friend class Ledger;
        Ledger* owner=nullptr; unsigned index=0;
        explicit Pin(Ledger* p,unsigned i) noexcept:owner(p),index(i){}
    public:
        Pin() noexcept=default;
        Pin(const Pin&)=delete; Pin& operator=(const Pin&)=delete;
        Pin(Pin&& p) noexcept:owner(std::exchange(p.owner,nullptr)),index(p.index){}
        Pin& operator=(Pin&& p) noexcept {if(this!=&p){reset();owner=std::exchange(p.owner,nullptr);index=p.index;}return *this;}
        ~Pin(){reset();}
        explicit operator bool() const noexcept{return owner!=nullptr;}
        bool read(unsigned i,W& out) const noexcept {if(!owner||i>=8)return false;out=owner->data[i];return true;}
        void reset() noexcept {if(auto* p=std::exchange(owner,nullptr))require(p->release(index));}
    };
    Ledger()=default; Ledger(const Ledger&)=delete; Ledger& operator=(const Ledger&)=delete;
    ~Ledger(){require(unpack(word.load()).phase==0);}
    // Only the trusted publisher calls publish; payload write is outside metadata CAS.
    bool publish(W v) noexcept {
        if(!change([](State& s){if(s.closed||s.phase||s.epoch==limit)return false;++s.epoch;s.phase=1;return true;}))return false;
        for(unsigned i=0;i<8;++i)data[i]=v+i;
        bool published=false;
        require(change([&](State& s){require(s.phase==1);published=!s.closed&&!s.revoked;s.phase=published?2:0;s.revoked=false;return true;}));return published;
    }
    Pin acquire(unsigned i) noexcept {if(i>=8)return {};if(!change([&](State& s){unsigned b=1u<<i;if(s.closed||s.phase!=2||(s.issued&b))return false;s.issued|=b;s.pins|=b;return true;}))return {};return Pin(this,i);}
    void close() noexcept {change([](State& s){if(s.closed)return false;s.closed=true;if(s.phase==1)s.revoked=true;return true;});}
    bool retire() noexcept {return change([](State& s){if(s.phase!=2||s.pins||(!s.closed&&s.issued!=255))return false;s.phase=s.issued=0;return true;});}
    bool rotate() noexcept {return change([](State& s){if(!s.closed||s.phase||s.domain==limit)return false;++s.domain;s.epoch=0;s.closed=false;return true;});}
};
static_assert(!std::is_copy_constructible_v<Ledger::Pin> && !std::is_copy_assignable_v<Ledger::Pin>);
static_assert(std::is_nothrow_move_constructible_v<Ledger::Pin> && std::is_nothrow_move_assignable_v<Ledger::Pin>);
static_assert(!std::is_constructible_v<Ledger::Pin,Ledger*,unsigned>);
static void check(bool b){if(!b)std::abort();}
int main(){
    constexpr unsigned rounds=2000; Ledger l;
    for(unsigned n=0;n<rounds;++n){
        check(l.publish(n*8));std::array<Ledger::Pin,8> pins;
        for(unsigned i=0;i<8;++i){pins[i]=l.acquire(i);check(bool(pins[i]));check(!l.acquire(i));}
        Ledger::Pin moved(std::move(pins[0]));std::uint64_t out=999;
        check(!pins[0].read(0,out)&&out==999);pins[0].reset();
        pins[1]=std::move(moved);check(!moved);check(!l.acquire(1));
        l.close();check(!l.acquire(7));check(!l.retire());check(!l.rotate());
        for(unsigned i=1;i<8;++i){check(pins[i].read(i,out)&&out==n*8+i);check(!pins[i].read(8,out));}
        pins[1].reset();pins[1].reset();
        for(unsigned i=2;i<8;++i){Ledger::Pin scope(std::move(pins[i]));check(bool(scope));check(!l.retire());}
        check(l.retire());check(l.rotate());
    }
    std::cout<<"rounds="<<rounds<<" pin_lifetimes="<<rounds*8<<" reads="<<rounds*7<<" rotations="<<rounds<<"\n";
}
