#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
#include <utility>

// Trusted host reference: the pool outlives every lease and concurrent call.
static void check(bool b) { if (!b) std::abort(); }
class Pool final {
    inline static std::atomic<std::uint64_t> next_{1};
    static std::uint64_t identity() noexcept {
        auto n=next_.load(std::memory_order_relaxed);
        while(n!=std::numeric_limits<std::uint64_t>::max())
            if(next_.compare_exchange_weak(n,n+1,std::memory_order_relaxed)) return n;
        return 0;
    }
    const std::uint64_t id_=identity();
    std::mutex mutex_;
    std::array<std::byte,8> data_{};
    std::uint64_t epoch_=0;
    unsigned size_=0,ready_=0,active_=0;
    bool closed_=false;
    void retire() noexcept { if(!(ready_|active_)){data_.fill(std::byte{0});size_=0;} }
public:
    class Ticket { friend class Pool; std::uint64_t pool_=0,epoch_=0; };
    class Lease {
        friend class Pool;
        Pool* owner_=nullptr; Ticket t_{}; unsigned recipient_=0;
    public:
        Lease()=default;
        Lease(const Lease&)=delete; Lease& operator=(const Lease&)=delete;
        Lease(Lease&& o) noexcept:owner_(std::exchange(o.owner_,nullptr)),t_(o.t_),recipient_(o.recipient_){}
        Lease& operator=(Lease&&)=delete;
        ~Lease(){reset();}
        void reset() noexcept { if(owner_) check(owner_->finish(*this)); }
        bool active() const noexcept {return owner_!=nullptr;}
    };
    ~Pool(){close();check(!active_);}
    bool publish(const std::byte* data,unsigned n,Ticket& out){
        std::lock_guard<std::mutex> lock(mutex_);
        if(!id_||closed_||size_||!data||!n||n>data_.size()||epoch_==std::numeric_limits<std::uint64_t>::max())return false;
        ++epoch_;size_=n;ready_=3;std::memcpy(data_.data(),data,n);out.pool_=id_;out.epoch_=epoch_;return true;
    }
    bool claim(const Ticket& t,unsigned r,Lease& out){
        std::lock_guard<std::mutex> lock(mutex_);
        if(closed_||out.owner_||r>=2||!valid(t)||!(ready_&(1u<<r)))return false;
        ready_&=~(1u<<r);active_|=1u<<r;out.owner_=this;out.t_=t;out.recipient_=r;return true;
    }
    bool cancel_ready(const Ticket& t,unsigned r){
        std::lock_guard<std::mutex> lock(mutex_);
        if(r>=2||!valid(t)||!(ready_&(1u<<r)))return false;
        ready_&=~(1u<<r);retire();return true;
    }
    bool read(const Lease& l,unsigned offset,std::byte& out){
        std::lock_guard<std::mutex> lock(mutex_);
        if(l.owner_!=this||!valid(l.t_)||!(active_&(1u<<l.recipient_))||offset>=size_)return false;
        out=data_[offset];return true;
    }
    bool finish(Lease& l) noexcept {
        std::lock_guard<std::mutex> lock(mutex_);
        if(l.owner_!=this||!valid(l.t_)||!(active_&(1u<<l.recipient_)))return false;
        active_&=~(1u<<l.recipient_);l.owner_=nullptr;retire();return true;
    }
    void close(){std::lock_guard<std::mutex> lock(mutex_);closed_=true;ready_=0;retire();}
    unsigned live(){std::lock_guard<std::mutex> lock(mutex_);return size_;}
private:
    bool valid(const Ticket& t)const noexcept{return id_&&size_&&t.pool_==id_&&t.epoch_==epoch_;}
};
int main(){
    constexpr unsigned rounds=512;
    const std::array<std::byte,3> data{std::byte{1},std::byte{2},std::byte{3}};
    unsigned claims=0,cancels=0;
    for(unsigned i=0;i<rounds;++i){
        Pool p;Pool::Ticket t;check(p.publish(data.data(),3,t));
        {Pool::Lease a;check(p.claim(t,0,a));Pool::Lease b(std::move(a));check(!a.active()&&b.active());check(!p.cancel_ready(t,0));}
        check(p.live()==3);check(p.cancel_ready(t,1)&&!p.cancel_ready(t,1)&&p.live()==0);
        Pool::Ticket fresh;check(p.publish(data.data(),3,fresh)&&!p.cancel_ready(t,0));
        try{Pool::Lease a;check(p.claim(fresh,0,a));throw 1;}catch(int){}
        check(p.live()==3);check(p.cancel_ready(fresh,1)&&p.live()==0);
    }
    for(unsigned i=0;i<rounds;++i){
        Pool p;Pool::Ticket t;check(p.publish(data.data(),3,t));Pool::Lease pin;check(p.claim(t,0,pin));
        std::atomic<bool> go{false};bool claimed=false,cancelled=false;
        std::thread a([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();Pool::Lease l;claimed=p.claim(t,1,l);if(claimed){std::byte v{};check(p.read(l,2,v)&&v==std::byte{3});}});
        std::thread b([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();cancelled=p.cancel_ready(t,1);});
        go.store(true,std::memory_order_release);a.join();b.join();check(claimed!=cancelled);claims+=claimed;cancels+=cancelled;
        p.close();check(p.live()==3);pin.reset();pin.reset();check(p.live()==0);
    }
    for(unsigned i=0;i<rounds;++i){
        Pool p;Pool::Ticket t;check(p.publish(data.data(),3,t));Pool::Lease pin;check(p.claim(t,0,pin));
        std::atomic<bool> go{false};
        std::thread a([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();pin.reset();});
        std::thread b([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();p.close();});
        go.store(true,std::memory_order_release);a.join();b.join();check(p.live()==0&&!pin.active());
    }
    std::cout<<"POOL_V4_PASS unwind_move="<<rounds<<" claim_cancel="<<rounds<<" claims="<<claims<<" cancels="<<cancels<<" close_reset="<<rounds<<'\n';
}
