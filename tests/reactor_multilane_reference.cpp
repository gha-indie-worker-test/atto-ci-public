// Linux host-only reference: per-producer SPSC queues, one reactor.
#include <array>
#include <atomic>
#include <cerrno>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
#include <sys/epoll.h>
#include <sys/eventfd.h>
#include <unistd.h>
static void need(bool ok) { if (!ok) std::abort(); }
struct Fd {
    int v;
    explicit Fd(int value):v(value){need(v>=0);}
    ~Fd(){::close(v);}
    Fd(const Fd&)=delete;
    Fd& operator=(const Fd&)=delete;
};
static void notify(int fd) {
    const std::uint64_t one=1;
    for (;;) {
        auto n=::write(fd,&one,sizeof(one));
        if(n==sizeof(one)) return;
        if(n<0 && errno==EINTR) continue;
        if(n<0 && errno==EAGAIN) return;
        need(false);
    }
}
static void drain(int fd) {
    std::uint64_t n;
    for (;;) {
        auto got=::read(fd,&n,sizeof(n));
        if(got==sizeof(n)) continue;
        if(got<0 && errno==EINTR) continue;
        if(got<0 && errno==EAGAIN) return;
        need(false);
    }
}
template<std::size_t N> struct Ring {
    alignas(64) std::atomic<std::uint64_t> head{0};
    alignas(64) std::atomic<std::uint64_t> tail{0};
    alignas(64) std::array<std::uint64_t,N> slots{};
    bool push(std::uint64_t v) {
        auto t=tail.load(std::memory_order_relaxed);
        if(t-head.load(std::memory_order_acquire)==N) return false;
        slots[t%N]=v;
        tail.store(t+1,std::memory_order_release);
        return true;
    }
    bool pop(std::uint64_t& v) {
        auto h=head.load(std::memory_order_relaxed);
        if(h==tail.load(std::memory_order_acquire)) return false;
        v=slots[h%N];
        head.store(h+1,std::memory_order_release);
        return true;
    }
};
template<std::size_t P,std::size_t N> void run(bool coalesce) {
    std::array<Ring<N>,P> q{};
    std::array<std::uint64_t,P> limits{},seen{},signals{};
    std::array<std::thread,P> producers;
    std::uint64_t total=0, consumed=0, waits=0;
    for(std::size_t i=0;i<P;++i) {
        limits[i]=(i==0 && P>1)?0:20000/(i+1);
        total+=limits[i];
    }
    Fd wake(::eventfd(0,EFD_NONBLOCK|EFD_CLOEXEC));
    Fd poll(::epoll_create1(EPOLL_CLOEXEC));
    epoll_event interest{};
    interest.events=EPOLLIN; interest.data.fd=wake.v;
    need(::epoll_ctl(poll.v,EPOLL_CTL_ADD,wake.v,&interest)==0);
    alignas(64) std::atomic<bool> armed{false};
    alignas(64) std::atomic<std::size_t> closed{0};
    auto announce=[&](std::size_t i) {
        if(!coalesce || armed.exchange(false,std::memory_order_acq_rel)) {
            notify(wake.v); ++signals[i];
        }
    };
    for(std::size_t i=0;i<P;++i) producers[i]=std::thread([&,i]{
        for(std::uint64_t j=0;j<limits[i];++j) {
            while(!q[i].push(j)) std::this_thread::yield();
            if((j+i)%7==0) std::this_thread::yield();
            announce(i);
        }
        closed.fetch_add(1,std::memory_order_acq_rel);
        announce(i); // close is itself a reason to wake the reactor
    });
    std::size_t cursor=0;
    auto consume_one=[&] {
        for(std::size_t k=0;k<P;++k) {
            auto i=(cursor+k)%P;
            std::uint64_t v=0;
            if(q[i].pop(v)) {
                need(v==seen[i] && seen[i]<limits[i]);
                ++seen[i]; ++consumed; cursor=(i+1)%P;
                return true;
            }
        }
        return false;
    };
    auto done=[&] {return closed.load(std::memory_order_acquire)==P && consumed==total;};
    while(!done()) {
        if(consume_one()) continue;
        drain(wake.v);
        std::this_thread::yield();
        armed.exchange(true,std::memory_order_acq_rel);
        std::this_thread::yield();
        if(consume_one() || done()) {
            armed.exchange(false,std::memory_order_acq_rel);
            continue;
        }
        epoll_event event{}; int n;
        do {n=::epoll_wait(poll.v,&event,1,5000);} while(n<0 && errno==EINTR);
        need(n==1 && event.data.fd==wake.v && (event.events&EPOLLIN));
        ++waits; armed.exchange(false,std::memory_order_acq_rel);
    }
    std::uint64_t sum=0;
    for(std::size_t i=0;i<P;++i) {
        producers[i].join(); sum+=signals[i];
        std::uint64_t v=0; need(seen[i]==limits[i] && !q[i].pop(v));
    }
    need(sum<=total+P && (coalesce || sum==total+P));
    std::cout<<"MULTILANE_PASS producers="<<P<<" cap="<<N<<" coalesce="<<coalesce
             <<" transfers="<<total<<" notifications="<<sum<<" waits="<<waits<<'\n';
}
int main(){
    for(bool c:{false,true}) {
        run<1,1>(c); run<2,1>(c); run<4,1>(c); run<4,64>(c);
    }
}
