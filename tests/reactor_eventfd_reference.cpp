// Linux host-only reference: one producer, one reactor, no guest execution.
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
        const auto n=::write(fd,&one,sizeof(one));
        if(n==sizeof(one)) return;
        if(n<0 && errno==EINTR) continue;
        if(n<0 && errno==EAGAIN) return; // already sticky/readable
        need(false);
    }
}
static void drain(int fd) {
    std::uint64_t n;
    for (;;) {
        const auto got=::read(fd,&n,sizeof(n));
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
template<std::size_t N> void run(bool coalesce, bool perturb) {
    constexpr std::uint64_t count=100000;
    Ring<N> q;
    Fd wake(::eventfd(0,EFD_NONBLOCK|EFD_CLOEXEC));
    Fd poll(::epoll_create1(EPOLL_CLOEXEC));
    epoll_event interest{};
    interest.events=EPOLLIN;
    interest.data.fd=wake.v;
    need(::epoll_ctl(poll.v,EPOLL_CTL_ADD,wake.v,&interest)==0);
    // Sticky kernel signal bridges the recheck-to-wait race. The shared RMW
    // establishes publication ordering even when the producer skips a syscall.
    alignas(64) std::atomic<bool> armed{false};
    std::uint64_t signals=0, waits=0;
    std::thread producer([&]{
        for(std::uint64_t i=0;i<count;++i){
            while(!q.push(i)) std::this_thread::yield();
            if(perturb && i%7==0) std::this_thread::yield();
            if(!coalesce || armed.exchange(false,std::memory_order_acq_rel)) {
                notify(wake.v); ++signals;
            }
        }
    });
    std::uint64_t expected=0, v=0;
    while(expected<count){
        if(q.pop(v)){need(v==expected++);continue;}
        drain(wake.v);
        if(perturb) std::this_thread::yield();
        armed.exchange(true,std::memory_order_acq_rel);
        if(perturb) std::this_thread::yield();
        if(q.pop(v)){
            armed.exchange(false,std::memory_order_acq_rel);
            need(v==expected++);continue;
        }
        if(perturb) std::this_thread::yield();
        epoll_event event{};
        int n;
        do { n=::epoll_wait(poll.v,&event,1,5000); } while(n<0 && errno==EINTR);
        need(n==1 && event.data.fd==wake.v && (event.events&EPOLLIN));
        ++waits;
        armed.exchange(false,std::memory_order_acq_rel);
    }
    producer.join();
    need(!q.pop(v));
    need(signals<=count && (coalesce || signals==count));
    std::cout<<"EVENTFD_PASS cap="<<N<<" coalesce="<<coalesce<<" perturb="<<perturb
             <<" transfers="<<count<<" signals="<<signals<<" waits="<<waits<<'\n';
}
int main(){
    for(bool perturb:{false,true}){
        run<1>(false,perturb); run<1>(true,perturb);
        run<64>(false,perturb); run<64>(true,perturb);
    }
}
