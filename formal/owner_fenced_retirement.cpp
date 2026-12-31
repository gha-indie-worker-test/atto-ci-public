// HOST_ONLY: fixed-capacity, mutex-serialized retirement reference.
// Caller must actually return physical work; no authentication of that event.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <mutex>
#include <optional>
#include <thread>

class Gate {
    using U = std::uint64_t;
    static constexpr U max = std::numeric_limits<U>::max();
    inline static std::atomic<U> last_owner{0};
    static U fresh_owner() {
        U old = last_owner.load(std::memory_order_relaxed);
        do { if (old == max) std::abort(); }
        while (!last_owner.compare_exchange_weak(old, old+1, std::memory_order_relaxed));
        return old+1;
    }
public:
    class Work {
        friend class Gate;
        U owner, generation, serial;
        unsigned slot;
        Work(U o,U g,U s,unsigned i):owner(o),generation(g),serial(s),slot(i){}
    };
    class Retirement {
        friend class Gate;
        U owner, generation;
        Retirement(U o,U g):owner(o),generation(g){}
    };
private:
    std::mutex lock;
    const U owner = fresh_owner();
    U generation;
    std::array<U,2> active{}, serial{};
    unsigned phase = 0;
public:
    explicit Gate(U g):generation(g){ if (!g) std::abort(); }
    std::optional<Work> admit() {
        std::lock_guard<std::mutex> guard(lock);
        if (phase != 0) return {};
        for (unsigned i=0;i<active.size();++i) {
            if (!active[i] && serial[i]!=max) {
                active[i]=++serial[i]; return Work(owner,generation,active[i],i);
            }
        }
        return {};
    }
    bool returned(const Work& w) {
        std::lock_guard<std::mutex> guard(lock);
        if (w.owner!=owner || w.generation!=generation || w.slot>=active.size() ||
            !active[w.slot] || active[w.slot]!=w.serial) return false;
        active[w.slot]=0; return true;
    }
    bool seal() {
        std::lock_guard<std::mutex> guard(lock);
        if (phase!=0) return false;
        phase=1; return true;
    }
    std::optional<Retirement> issue() {
        std::lock_guard<std::mutex> guard(lock);
        if (phase!=1 || active[0] || active[1]) return {};
        phase=2; return Retirement(owner,generation);
    }
    bool publish(const Retirement& r) {
        std::lock_guard<std::mutex> guard(lock);
        if (phase!=2 || r.owner!=owner || r.generation!=generation) return false;
        phase=3; return true;
    }
    bool restart() {
        std::lock_guard<std::mutex> guard(lock);
        if (phase!=3 || generation==max) return false;
        ++generation; phase=0; serial.fill(0); return true;
    }
};
static void check(bool b){if(!b)std::abort();}
#ifndef ATTO_RETIREMENT_ALLOCATION_TEST
int main(){
    constexpr unsigned rounds=128, contenders=4;
    constexpr auto max=std::numeric_limits<std::uint64_t>::max();
    unsigned races=0, wins=0, denials=0, reuse=0;
    for(unsigned round=0;round<rounds;++round){
        Gate a(max-1), b(max-1);
        std::optional<Gate::Work> stale_work;
        std::optional<Gate::Retirement> stale_receipt;
        for(unsigned incarnation=0;incarnation<2;++incarnation){
            auto first=a.admit(), second=a.admit(), foreign_work=b.admit();
            check(first&&second&&foreign_work&&!a.admit());
            check(!a.returned(*foreign_work)&&b.returned(*foreign_work));
            if(stale_work)check(!a.returned(*stale_work));
            check(a.returned(*first));
            auto replacement=a.admit();
            check(replacement&&!a.returned(*first)); ++reuse;
            check(a.seal()&&!a.admit()&&!a.issue()&&!a.restart());
            check(a.returned(*replacement)&&!a.returned(*replacement)&&!a.issue());
            check(a.returned(*second));
            auto receipt=a.issue(); check(receipt.has_value()&&!a.issue()&&!a.restart());
            if(stale_receipt)check(!a.publish(*stale_receipt));
            check(b.seal());auto foreign=b.issue();
            check(foreign&&!a.publish(*foreign)&&b.publish(*foreign));
            std::atomic<bool> start{false};
            std::array<bool,contenders> won{};
            std::array<std::thread,contenders> threads;
            for(unsigned i=0;i<contenders;++i)threads[i]=std::thread([&,i]{
                while(!start.load(std::memory_order_acquire))std::this_thread::yield();
                won[i]=a.publish(*receipt);
            });
            start.store(true,std::memory_order_release);
            for(auto& t:threads)t.join();
            unsigned count=0;for(bool w:won)count+=w;
            check(count==1&&!a.publish(*receipt)); ++races;wins+=count;denials+=contenders-count;
            stale_work=second;stale_receipt=receipt;
            check(a.restart()==(incarnation==0)&&b.restart()==(incarnation==0));
        }
    }
    std::printf("FENCED_NATIVE_PASS races=%u attempts=%u wins=%u denials=%u reuse=%u\n",races,races*contenders,wins,denials,reuse);
}
#endif
