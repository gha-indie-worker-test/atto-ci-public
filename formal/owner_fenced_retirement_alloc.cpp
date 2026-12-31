// HOST_ONLY: measures intercepted allocation entry points in gate operations.
// Linker wrapping does not observe allocations internal to shared libraries.
#define ATTO_RETIREMENT_ALLOCATION_TEST
#include "owner_fenced_retirement.cpp"
#include <new>

static thread_local bool measuring = false;
static thread_local unsigned calls = 0;
static void count() noexcept { if (measuring) ++calls; }
extern "C" {
void* __real_malloc(std::size_t);
void* __real_calloc(std::size_t, std::size_t);
void* __real_realloc(void*, std::size_t);
void* __real_aligned_alloc(std::size_t, std::size_t);
int __real_posix_memalign(void**, std::size_t, std::size_t);
void* __wrap_malloc(std::size_t n) { count(); return __real_malloc(n); }
void* __wrap_calloc(std::size_t n, std::size_t s) { count(); return __real_calloc(n,s); }
void* __wrap_realloc(void* p, std::size_t n) { count(); return __real_realloc(p,n); }
void* __wrap_aligned_alloc(std::size_t a, std::size_t n) { count(); return __real_aligned_alloc(a,n); }
int __wrap_posix_memalign(void** p, std::size_t a, std::size_t n) { count(); return __real_posix_memalign(p,a,n); }
}
void* operator new(std::size_t n) {
    count(); if (void* p=__real_malloc(n ? n : 1)) return p;
    throw std::bad_alloc();
}
void* operator new[](std::size_t n) { return ::operator new(n); }
void* operator new(std::size_t n, std::align_val_t a) {
    count(); void* p=nullptr;
    if (__real_posix_memalign(&p,static_cast<std::size_t>(a),n ? n : 1)==0) return p;
    throw std::bad_alloc();
}
void* operator new[](std::size_t n, std::align_val_t a) { return ::operator new(n,a); }
[[gnu::noinline]] static void release(void* p) noexcept { std::free(p); }
void operator delete(void* p) noexcept { release(p); }
void operator delete[](void* p) noexcept { release(p); }
void operator delete(void* p, std::size_t) noexcept { release(p); }
void operator delete[](void* p, std::size_t) noexcept { release(p); }
void operator delete(void* p, std::align_val_t) noexcept { release(p); }
void operator delete[](void* p, std::align_val_t) noexcept { release(p); }
void operator delete(void* p, std::size_t, std::align_val_t) noexcept { release(p); }
void operator delete[](void* p, std::size_t, std::align_val_t) noexcept { release(p); }

static void begin() { check(!measuring); calls=0; measuring=true; }
static unsigned end() { measuring=false; return calls; }
int main() {
    // Verify that each hook is live; volatile function pointers prevent elision.
    auto* volatile alloc = &std::malloc;
    auto* volatile resize = &std::realloc;
    auto* volatile zeroed = &std::calloc;
    auto* volatile aligned = &std::aligned_alloc;
    auto* volatile posix = &::posix_memalign;
    begin();
    void* p=alloc(16); check(p); p=resize(p,32); check(p); std::free(p);
    p=zeroed(2,8); check(p); std::free(p);
    p=aligned(64,64); check(p); std::free(p);
    check(posix(&p,64,64)==0); std::free(p);
    p=::operator new(16); ::operator delete(p);
    p=::operator new[](16); ::operator delete[](p);
    p=::operator new(64,std::align_val_t{64}); ::operator delete(p,std::align_val_t{64});
    p=::operator new[](64,std::align_val_t{64}); ::operator delete[](p,std::align_val_t{64});
    check(end()==9);
    constexpr unsigned cycles=16384, contenders=4;
    Gate gate(1), foreign(1);
    auto foreign_work=foreign.admit(); check(foreign_work.has_value());
    std::optional<Gate::Work> stale;
    std::optional<Gate::Retirement> old;
    unsigned allocations=0;
    for (unsigned i=0;i<cycles;++i) {
        begin();
        auto a=gate.admit(), b=gate.admit(); check(a&&b&&!gate.admit());
        check(!gate.returned(*foreign_work));
        if(stale)check(!gate.returned(*stale));
        check(gate.returned(*a)); auto c=gate.admit(); check(c&&!gate.returned(*a));
        check(gate.seal()&&!gate.admit()&&!gate.issue()&&!gate.restart());
        check(gate.returned(*b)&&gate.returned(*c)&&!gate.returned(*c));
        auto r=gate.issue(); check(r&&!gate.issue());
        if(old)check(!gate.publish(*old));
        check(gate.publish(*r)&&!gate.publish(*r)&&gate.restart());
        stale=c; old=r;
        allocations+=end();
    }
    check(allocations==0);
    unsigned races=0;
    for(unsigned i=0;i<128;++i){
        check(gate.seal()); auto receipt=gate.issue(); check(receipt.has_value());
        std::atomic<bool> start{false};
        std::array<bool,contenders> won{};
        std::array<unsigned,contenders> measured{};
        std::array<std::thread,contenders> threads;
        for(unsigned j=0;j<contenders;++j)threads[j]=std::thread([&,j]{
            while(!start.load(std::memory_order_acquire))std::this_thread::yield();
            begin(); won[j]=gate.publish(*receipt); measured[j]=end();
        });
        start.store(true,std::memory_order_release);
        for(auto& t:threads)t.join();
        unsigned count_wins=0; for(unsigned j=0;j<contenders;++j){count_wins+=won[j]; allocations+=measured[j];}
        check(count_wins==1&&gate.restart()); ++races;
    }
    check(allocations==0);
    std::printf("FENCED_ALLOC_PASS cycles=%u races=%u attempts=%u controls=9 intercepted_allocations=%u\n",cycles,races,races*contenders,allocations);
}
