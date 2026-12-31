#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>

// Trusted single-instance admission reference; not a payload pool or scheduler.
static void check(bool ok) { if (!ok) std::abort(); }
class Gate final {
public:
    struct Ticket { unsigned producer=3; std::uint64_t epoch=0; };
    Gate()=default;
    Gate(const Gate&)=delete;
    Gate& operator=(const Gate&)=delete;
    bool request(unsigned p, Ticket& out) {
        std::lock_guard<std::mutex> guard(mu_);
        out={};
        if (closed_ || p>=3 || phase_[p] || epoch_[p]==std::numeric_limits<std::uint64_t>::max()) return false;
        phase_[p]=1; ++epoch_[p]; queue_[len_++]=p; out={p,epoch_[p]}; return true;
    }
    bool admit(Ticket t) {
        std::lock_guard<std::mutex> guard(mu_);
        if (closed_ || !valid(t,1) || used_==2 || !len_ || queue_[0]!=t.producer) return false;
        erase(0); phase_[t.producer]=2; ++used_; return true;
    }
    bool cancel(Ticket t) {
        std::lock_guard<std::mutex> guard(mu_);
        if (!valid(t,1)) return false;
        unsigned at=0; while (at<len_ && queue_[at]!=t.producer) ++at;
        check(at<len_); erase(at); phase_[t.producer]=0; return true;
    }
    bool finish(Ticket t) {
        std::lock_guard<std::mutex> guard(mu_);
        if (!valid(t,2)) return false;
        phase_[t.producer]=0; --used_; return true;
    }
    void close() {
        std::lock_guard<std::mutex> guard(mu_);
        closed_=true; while (len_) phase_[queue_[--len_]]=0;
    }
    unsigned used() { std::lock_guard<std::mutex> guard(mu_); return used_; }
private:
    std::mutex mu_;
    std::array<unsigned,3> phase_{},queue_{};
    std::array<std::uint64_t,3> epoch_{};
    unsigned len_=0,used_=0; bool closed_=false;
    bool valid(Ticket t,unsigned phase) const noexcept {
        return t.producer<3 && t.epoch && epoch_[t.producer]==t.epoch && phase_[t.producer]==phase;
    }
    void erase(unsigned at) noexcept {
        for (unsigned i=at+1;i<len_;++i) queue_[i-1]=queue_[i];
        --len_;
    }
};
int main() {
    constexpr unsigned rounds=512;
    for(unsigned i=0;i<rounds;++i) {
        Gate g; Gate::Ticket a,b,c,next;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));
        check(!g.admit(c)&&g.cancel(b)&&!g.cancel(b));
        check(!g.admit(c)&&g.admit(a)&&g.admit(c)&&g.used()==2);
        check(g.request(1,next)&&!g.admit(next)&&!g.cancel(b));
        check(g.finish(a)&&!g.finish(a)&&g.admit(next));
        g.close();check(g.used()==2&&!g.request(0,a)&&!g.cancel(next));
        check(g.finish(c)&&g.finish(next)&&g.used()==0);
    }
    unsigned grant=0,cancel=0;
    for(unsigned i=0;i<rounds;++i) {
        Gate g;Gate::Ticket a,b,c;check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));
        std::atomic<bool> go{false};bool won=false,dropped=false;
        std::thread x([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();won=g.admit(a);});
        std::thread y([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();dropped=g.cancel(a);});
        go.store(true,std::memory_order_release);x.join();y.join();
        check(won!=dropped);grant+=won;cancel+=dropped;
        check(!g.admit(c)&&g.admit(b));
        if(won){check(!g.admit(c)&&g.finish(a));}
        check(g.admit(c)&&g.used()==2);
        g.close();check(g.finish(b)&&g.finish(c)&&g.used()==0);
    }
    std::cout << "FIFO_PASS deterministic="<<rounds<<" admit_cancel="<<rounds<<" grant="<<grant<<" cancel="<<cancel<<'\n';
}
