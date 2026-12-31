#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <limits>
#include <mutex>
#include <new>
#include <thread>
#include <utility>

// Trusted host reference. Pool lifetime must outlive all operations and leases.
static thread_local unsigned new_calls=0;
void* operator new(std::size_t n){++new_calls;if(auto p=std::malloc(n?n:1))return p;throw std::bad_alloc();}
void* operator new[](std::size_t n){return ::operator new(n);}
void operator delete(void* p) noexcept{std::free(p);}
void operator delete[](void* p) noexcept{std::free(p);}
void operator delete(void* p,std::size_t) noexcept{std::free(p);}
void operator delete[](void* p,std::size_t) noexcept{std::free(p);}
static void check(bool b){if(!b)std::abort();}
static std::atomic<std::uint64_t> next_pool{1};
static std::uint64_t id(){auto n=next_pool.load(std::memory_order_relaxed);while(n!=std::numeric_limits<std::uint64_t>::max()){if(next_pool.compare_exchange_weak(n,n+1,std::memory_order_relaxed))return n;}return 0;}
class Pool final{
    struct Slot{std::array<std::byte,8> data{};std::uint64_t epoch=0;unsigned size=0,ready=0,active=0;};
    const std::uint64_t id_=id();std::mutex mutex_;Slot s_;bool closed_=false;
    void retire() noexcept{if(!(s_.ready|s_.active)){s_.data.fill(std::byte{0});s_.size=0;}}
public:
    class Ticket{friend class Pool;std::uint64_t pool_=0,epoch_=0;};
    class Lease{friend class Pool;Ticket t_;unsigned r_=0;
    public:Lease()=default;Lease(const Lease&)=delete;Lease& operator=(const Lease&)=delete;
        Lease(Lease&& o) noexcept:t_(std::exchange(o.t_,Ticket{})),r_(o.r_){};
        Lease& operator=(Lease&&)=delete;~Lease(){if(t_.pool_)std::abort();}
    };
    ~Pool(){close();check(!s_.active);}
    bool publish(const std::byte* data,unsigned n,Ticket& out){
        std::lock_guard<std::mutex> l(mutex_);out={};
        if(!id_||closed_||!data||!n||n>8||s_.size||s_.epoch==std::numeric_limits<std::uint64_t>::max())return false;
        ++s_.epoch;s_.size=n;s_.ready=3;std::memcpy(s_.data.data(),data,n);out.pool_=id_;out.epoch_=s_.epoch;return true;
    }
    bool claim(const Ticket& t,unsigned r,Lease& out){
        std::lock_guard<std::mutex> l(mutex_);
        if(closed_||out.t_.pool_||r>=2||!valid(t)||!(s_.ready&(1u<<r)))return false;
        s_.ready&=~(1u<<r);s_.active|=1u<<r;out.t_=t;out.r_=r;return true;
    }
    bool read(const Lease& a,unsigned off,std::byte& out){
        std::lock_guard<std::mutex> l(mutex_);
        if(!valid(a.t_)||!(s_.active&(1u<<a.r_))||off>=s_.size)return false;
        out=s_.data[off];return true;
    }
    bool finish(Lease& a){
        std::lock_guard<std::mutex> l(mutex_);
        if(!valid(a.t_)||!(s_.active&(1u<<a.r_)))return false;
        s_.active&=~(1u<<a.r_);a.t_={};retire();return true;
    }
    void close(){std::lock_guard<std::mutex> l(mutex_);closed_=true;s_.ready=0;retire();}
    unsigned live(){std::lock_guard<std::mutex> l(mutex_);return s_.size;}
private:bool valid(const Ticket& t)const noexcept{return id_&&t.pool_==id_&&t.epoch_==s_.epoch&&s_.size;}
};
int main(){
    constexpr unsigned rounds=1024;const std::array<std::byte,3> data{std::byte{1},std::byte{2},std::byte{3}};
    unsigned claim_wins=0,close_wins=0;
    for(unsigned i=0;i<rounds;++i){
        Pool p;Pool::Ticket t;Pool::Lease a,b;check(p.publish(data.data(),3,t));check(p.claim(t,0,a)&&p.claim(t,1,b));
        std::atomic<bool> go{false};auto finish=[&](Pool::Lease& x){while(!go.load(std::memory_order_acquire))std::this_thread::yield();auto n=new_calls;std::byte v{};check(p.read(x,2,v)&&v==std::byte{3});check(p.finish(x)&&!p.finish(x));check(new_calls==n);};
        std::thread x([&]{finish(a);}),y([&]{finish(b);});go.store(true,std::memory_order_release);x.join();y.join();check(p.live()==0);
        Pool::Ticket fresh;check(p.publish(data.data(),3,fresh)&&!p.claim(t,0,a));p.close();check(p.live()==0);
    }
    for(unsigned i=0;i<rounds;++i){
        Pool p;Pool::Ticket t;Pool::Lease pin;check(p.publish(data.data(),3,t));check(p.claim(t,0,pin));
        std::atomic<bool> go{false};bool won=false;
        std::thread x([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();auto n=new_calls;Pool::Lease a;won=p.claim(t,1,a);if(won){std::byte v{};check(p.read(a,1,v)&&v==std::byte{2});check(p.finish(a));}check(new_calls==n);});
        std::thread y([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();auto n=new_calls;p.close();check(new_calls==n);});
        go.store(true,std::memory_order_release);x.join();y.join();if(won)++claim_wins;else ++close_wins;
        check(p.live()==3);std::byte v{};check(p.read(pin,0,v)&&v==std::byte{1});check(p.finish(pin)&&p.live()==0);
    }
    // Both linearizations are also forced without relying on scheduler luck.
    {Pool p;Pool::Ticket t;Pool::Lease a;check(p.publish(data.data(),3,t)&&p.claim(t,0,a));p.close();check(p.finish(a)&&p.live()==0);}
    {Pool p;Pool::Ticket t;Pool::Lease a;check(p.publish(data.data(),3,t));p.close();check(!p.claim(t,0,a)&&p.live()==0);}
    std::cout<<"POOL_V3_PASS final_release_races="<<rounds<<" claim_close_races="<<rounds<<" claim_wins="<<claim_wins<<" close_wins="<<close_wins<<" forced_orders=2 worker_new_calls=0\n";
}
