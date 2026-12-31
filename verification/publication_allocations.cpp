// Count C++ allocation calls only in the calling thread's measured operations.
// POSIX host reference: not a count of malloc, OS allocation, or guest GC.
#define PUBLICATION_FIXED_NO_MAIN
#include "publication_fixed.cpp"
#undef PUBLICATION_FIXED_NO_MAIN
#include <new>

thread_local bool measuring = false;
thread_local std::uint64_t allocations = 0;
void record() { if (measuring) ++allocations; }
void* operator new(std::size_t n) {
  record();
  if (auto* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void* operator new[](std::size_t n) { return ::operator new(n); }
void* operator new(std::size_t n, std::align_val_t alignment) {
  record(); void* p = nullptr;
  if (posix_memalign(&p, static_cast<std::size_t>(alignment), n ? n : 1) == 0) return p;
  throw std::bad_alloc();
}
void* operator new[](std::size_t n, std::align_val_t a) { return ::operator new(n,a); }
[[gnu::noinline]] void operator delete(void* p) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete[](void* p) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete(void* p, std::size_t) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete[](void* p, std::size_t) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete(void* p, std::align_val_t) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete[](void* p, std::align_val_t) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete(void* p, std::size_t, std::align_val_t) noexcept { std::free(p); }
[[gnu::noinline]] void operator delete[](void* p, std::size_t, std::align_val_t) noexcept { std::free(p); }

int main() {
  measuring = true;
  // Direct calls serve as non-elidable positive controls for the hook.
  auto* p = ::operator new(16);
  auto* q = ::operator new(64, std::align_val_t{64});
  ::operator delete(p); ::operator delete(q, std::align_val_t{64});
  measuring = false;
  check(allocations == 2);
  allocations = 0;
  Publication box({0,0});
  std::atomic<bool> start=false;
  std::atomic<std::uint64_t> measured=0, counted=0, accepted=0, rejected=0;
  std::array<std::thread,4> workers;
  for (auto& t:workers) t=std::thread([&]{
    while (!start.load(std::memory_order_acquire)) std::this_thread::yield();
    std::uint64_t local_ok=0, local_no=0;
    allocations=0; measuring=true;
    for (int i=0;i<25000;++i) {
      auto s=box.read();
      auto r=box.publish(s.version,payload(s.version+1),true);
      if (r.accepted) ++local_ok; else ++local_no;
      auto bad=box.publish(r.state.version,0,false); check(!bad.accepted);
      auto snap=box.read(); check(snap.payload==payload(snap.version));
    }
    measuring=false;
    counted+=allocations; measured+=100000; accepted+=local_ok; rejected+=local_no;
  });
  start.store(true,std::memory_order_release);
  for (auto& t:workers) t.join();
  check(accepted+rejected==100000 && box.read().version==accepted);
  check(counted==0 && measured==400000);
  std::cout<<"operations="<<measured<<" allocations="<<counted<<" accepted="<<accepted<<" contended="<<rejected<<" controls=2\n";
}
