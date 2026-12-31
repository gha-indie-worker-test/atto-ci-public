// Host-only reference. Trusted value tokens; not cryptographic capabilities.
// Owner must outlive calls; retirement drains pins before physical destruction.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <optional>
#include <thread>
using U=std::uint64_t;
constexpr U cap=std::numeric_limits<U>::max();
void check(bool x){if(!x)std::abort();}
class Authority {
    std::atomic<U> last_{0};
public:
    U allocate(){auto old=last_.load(std::memory_order_relaxed);while(old!=cap){if(last_.compare_exchange_weak(old,old+1,std::memory_order_relaxed))return old+1;}return 0;}
};
struct Token { U owner, generation; unsigned handle; };
struct Snapshot { U version,payload; bool operator==(const Snapshot&)const=default; };
class Pool {
    struct Slot { Snapshot value{}; unsigned pins=0; };
    struct Handle { U generation=0; unsigned slot=0; bool live=false; };
    static inline Authority authority_;
    const U owner_;
    mutable std::mutex gate_;
    std::array<Slot,3> slots_{};
    std::array<Handle,2> handles_{};
    unsigned current_=0;
    bool retired_=false;
    bool matches(Token t)const{return t.owner==owner_&&owner_!=0&&t.handle<handles_.size()&&handles_[t.handle].live&&handles_[t.handle].generation==t.generation&&t.generation!=0;}
public:
    enum class Status { ok, stale, full, exhausted, retired };
    explicit Pool(Snapshot initial={0,0}):owner_(authority_.allocate()){check(owner_!=0);slots_[0].value=initial;}
    Pool(const Pool&)=delete;Pool& operator=(const Pool&)=delete;
    std::optional<Token> pin(){std::lock_guard lock(gate_);if(retired_)return {};for(unsigned i=0;i<handles_.size();++i){auto& h=handles_[i];if(!h.live&&h.generation!=cap){++h.generation;h.slot=current_;h.live=true;++slots_[current_].pins;return Token{owner_,h.generation,i};}}return {};}
    std::optional<Snapshot> read(Token t)const{std::lock_guard lock(gate_);if(!matches(t))return {};return slots_[handles_[t.handle].slot].value;}
    bool release(Token t){std::lock_guard lock(gate_);if(!matches(t))return false;auto& h=handles_[t.handle];check(slots_[h.slot].pins>0);--slots_[h.slot].pins;h.live=false;return true;}
    Snapshot current()const{std::lock_guard lock(gate_);return slots_[current_].value;}
    Status publish(U expected,U payload){std::lock_guard lock(gate_);auto v=slots_[current_].value.version;if(retired_)return Status::retired;if(expected!=v)return Status::stale;if(v==cap)return Status::exhausted;for(unsigned i=0;i<slots_.size();++i){if(i!=current_&&slots_[i].pins==0){slots_[i].value={v+1,payload};current_=i;return Status::ok;}}return Status::full;}
    void retire(){std::lock_guard lock(gate_);retired_=true;}
    bool drained()const{std::lock_guard lock(gate_);return retired_&&!handles_[0].live&&!handles_[1].live;}
};
int main(){using S=Pool::Status;Pool a,b;auto x=*a.pin(),y=*b.pin();check(x.owner!=y.owner);check(!b.release(x)&&!b.read(x));check(a.release(x)&&!a.release(x)&&!a.read(x));auto z=*a.pin();check(z.handle==x.handle&&z.generation==x.generation+1);check(!a.release(x)&&a.read(z)==Snapshot{0,0});check(!a.release(Token{z.owner,z.generation,9}));check(a.publish(0,1)==S::ok);auto w=*a.pin();check(a.publish(1,2)==S::ok);check(a.publish(2,3)==S::full&&a.current()==Snapshot{2,2});a.retire();check(!a.pin()&&a.publish(2,3)==S::retired&&!a.drained());check(a.read(z)==Snapshot{0,0}&&a.read(w)==Snapshot{1,1});check(a.release(z)&&!a.drained());check(a.release(w)&&a.drained()&&!a.release(w));check(b.release(y));Pool edge({cap-1,0});check(edge.publish(cap-1,1)==S::ok&&edge.publish(cap,2)==S::exhausted);
    Pool p;std::atomic<bool> start=false,done=false;std::atomic<U> published=0,pins=0,duplicates=0,stale=0,full=0;
    std::array<std::thread,2> writers,readers;
    for(auto& t:writers)t=std::thread([&]{while(!start.load())std::this_thread::yield();for(int i=0;i<20000;){auto v=p.current().version;auto r=p.publish(v,v+1);if(r==S::ok){++i;++published;}else if(r==S::stale)++stale;else if(r==S::full){++full;std::this_thread::yield();}else std::abort();}});
    for(auto& t:readers)t=std::thread([&]{while(!start.load())std::this_thread::yield();do{auto tok=p.pin();check(tok.has_value());auto s=p.read(*tok);check(s&&s->version==s->payload);std::this_thread::yield();check(p.read(*tok)==s);check(p.release(*tok));check(!p.release(*tok)&&!p.read(*tok));++pins;++duplicates;}while(!done.load());});
    start=true;for(auto& t:writers)t.join();done=true;for(auto& t:readers)t.join();p.retire();check(p.drained()&&p.current()==Snapshot{40000,40000});std::cout<<"published="<<published<<" pins="<<pins<<" duplicate_rejections="<<duplicates<<" stale="<<stale<<" full="<<full<<'\n';
    // Competing retirement and release on a separate pool: exactly one release succeeds.
    for(int i=0;i<200;++i){Pool q;auto token=*q.pin();std::atomic<unsigned> released=0;std::thread l([&]{released+=q.release(token);}),r([&]{q.retire();released+=q.release(token);});l.join();r.join();check(released==1&&q.drained());}std::cout<<"retirement_races=200\n";
}
