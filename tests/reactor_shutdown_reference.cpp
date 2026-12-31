// Host-only forced-stop admission/retirement reference. No kernel payload I/O.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <thread>
#include <sys/eventfd.h>
#include <unistd.h>
#include <cerrno>
static void need(bool ok) { if (!ok) std::abort(); }
// The high bit seals admission; low bits count active producer leases.
struct Gate {
  static constexpr std::uint64_t stop = 1ULL << 63;
  std::atomic<std::uint64_t> state{0};
  bool enter() {
    auto n=state.load(std::memory_order_acquire);
    for (;;) {
      if (n&stop) return false;
      need(n<stop-1);
      if (state.compare_exchange_weak(n,n+1,std::memory_order_acq_rel)) return true;
    }
  }
  void leave() { need((state.fetch_sub(1,std::memory_order_acq_rel)&~stop)>0); }
  void seal() { state.fetch_or(stop,std::memory_order_acq_rel); }
  bool quiescent() const { return state.load(std::memory_order_acquire)==stop; }
};
static void notify(int fd) {
  const std::uint64_t one=1;
  for (;;) {
    auto n=::write(fd,&one,sizeof(one));
    if (n==sizeof(one)) return;
    if (n<0 && errno==EINTR) continue;
    if (n<0 && errno==EAGAIN) return;
    need(false);
  }
}
// A leased submission can race seal. Its outcome is accepted then retired,
// or denied before touching the notification descriptor. No descriptor access
// after lease release. The host owns object lifetime until all callers join.
static void run(unsigned iterations) {
  std::uint64_t accepted=0,denied=0;
  for (unsigned trial=0;trial<iterations;++trial) {
    Gate g;
    const int fd=::eventfd(0,EFD_NONBLOCK|EFD_CLOEXEC); need(fd>=0);
    std::atomic<unsigned> ready{0}, attempted{0}, completed{0}, refused{0};
    std::atomic<bool> release{false};
    std::array<std::thread,3> workers;
    for(auto& w:workers) w=std::thread([&]{
      ready.fetch_add(1,std::memory_order_release);
      while(!release.load(std::memory_order_acquire)) std::this_thread::yield();
      for(unsigned i=0;i<8;++i) {
        attempted.fetch_add(1,std::memory_order_relaxed);
        if(!g.enter()) { refused.fetch_add(1,std::memory_order_relaxed); continue; }
        if(i%2==0) std::this_thread::yield();
        notify(fd);
        completed.fetch_add(1,std::memory_order_relaxed);
        g.leave();
      }
    });
    while(ready.load(std::memory_order_acquire)!=workers.size()) std::this_thread::yield();
    release.store(true,std::memory_order_release);
    // Force both a fully denied history and a seal with active or completed work.
    if(trial%2) while(attempted.load(std::memory_order_relaxed)==0) std::this_thread::yield();
    g.seal();
    need(!g.enter());
    while(!g.quiescent()) std::this_thread::yield();
    std::uint64_t value=0; auto n=::read(fd,&value,sizeof(value));
    if(n<0) { need(errno==EAGAIN); value=0; } else need(n==sizeof(value));
    need(value==completed.load(std::memory_order_relaxed));
    need(::close(fd)==0); // no producer holds a lease; denied calls cannot touch fd
    for(auto& w:workers) w.join();
    need(completed.load()+refused.load()==workers.size()*8);
    accepted+=completed.load(); denied+=refused.load();
  }
  need(denied>0);
  std::cout<<"SHUTDOWN_PASS trials="<<iterations<<" accepted="<<accepted<<" denied="<<denied<<'\n';
}
int main() {
  // Deterministic active-lease ordering: seal cannot imply physical quiescence.
  Gate g; need(g.enter()); g.seal(); need(!g.enter()&&!g.quiescent());
  g.leave(); need(g.quiescent()); g.seal(); need(g.quiescent());
  run(1000);
}
