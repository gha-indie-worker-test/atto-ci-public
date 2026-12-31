// Host reference: bounded slots with move-only pins, mutex serialization.
// One shared control allocation at construction; no explicit per-operation allocation.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>
#include <utility>
#include <type_traits>
struct Snapshot { uint64_t version, payload; bool operator==(const Snapshot&) const = default; };
constexpr auto maxv=std::numeric_limits<uint64_t>::max();
void check(bool b) { if(!b) std::abort(); }
class Pool {
  struct Slot { Snapshot value{}; unsigned pins=0; };
  struct Control {
    std::mutex gate;
    std::array<Slot,3> slots{};
    unsigned current=0, total=0;
    explicit Control(Snapshot s) { slots[0].value=s; }
  };
  std::shared_ptr<Control> c_;
public:
  class Pin {
    friend class Pool;
    std::shared_ptr<Control> c_;
    unsigned index_=0;
    Pin(const std::shared_ptr<Control>& c,unsigned i) noexcept:c_(c),index_(i){}
  public:
    Pin(const Pin&)=delete; Pin& operator=(const Pin&)=delete;
    Pin(Pin&& p) noexcept:c_(std::move(p.c_)),index_(p.index_){}
    Pin& operator=(Pin&& p) noexcept {
      if(this!=&p){reset();c_=std::move(p.c_);index_=p.index_;} return *this;
    }
    ~Pin(){reset();}
    void reset() noexcept {
      // Retain ownership until after unlocking, including the last outstanding pin.
      auto c=std::move(c_); if(!c)return;
      std::lock_guard lock(c->gate); check(c->slots[index_].pins>0 && c->total>0);
      --c->slots[index_].pins; --c->total;
    }
    std::optional<Snapshot> read() const {
      if(!c_)return std::nullopt;
      std::lock_guard lock(c_->gate); return c_->slots[index_].value;
    }
  };
  explicit Pool(Snapshot s):c_(std::make_shared<Control>(s)){}
  Pool(const Pool&)=delete; Pool& operator=(const Pool&)=delete;
  std::optional<Pin> pin(){
    std::lock_guard lock(c_->gate);
    if(c_->total==2)return std::nullopt;
    auto i=c_->current; ++c_->total; ++c_->slots[i].pins;
    return Pin(c_,i);
  }
  Snapshot read(){std::lock_guard lock(c_->gate); return c_->slots[c_->current].value;}
  enum class Status { ok, stale, exhausted, full, invalid };
  Status publish(uint64_t expected,uint64_t payload,bool valid=true){
    std::lock_guard lock(c_->gate); auto v=c_->slots[c_->current].value.version;
    if(!valid)return Status::invalid;
    if(expected!=v)return Status::stale;
    if(v==maxv)return Status::exhausted;
    for(unsigned i=0;i<c_->slots.size();++i){
      if(i==c_->current || c_->slots[i].pins)continue;
      c_->slots[i].value={v+1,payload};c_->current=i;return Status::ok;
    }
    return Status::full;
  }
};
static_assert(!std::is_copy_constructible_v<Pool::Pin> && std::is_nothrow_move_constructible_v<Pool::Pin>);
constexpr uint64_t payload(uint64_t v){return v*0x9e3779b97f4a7c15ULL;}
#ifndef PUBLICATION_SLOT_POOL_NO_MAIN
int main(){
  using S=Pool::Status;
  Pool p({0,0});auto a=p.pin();check(a&&a->read()==Snapshot{0,0});
  check(p.publish(0,11)==S::ok);auto b=p.pin();check(b&&b->read()==Snapshot{1,11});
  check(!p.pin());check(p.publish(1,22)==S::ok);
  check(p.publish(2,33)==S::full && p.read()==Snapshot{2,22});
  check(a->read()==Snapshot{0,0} && b->read()==Snapshot{1,11});
  Pool::Pin moved=std::move(*a);check(!a->read());a->reset();moved.reset();moved.reset();
  check(p.publish(2,33)==S::ok && b->read()==Snapshot{1,11});
  check(p.publish(2,44)==S::stale && p.read()==Snapshot{3,33});
  check(p.publish(3,44,false)==S::invalid && p.read()==Snapshot{3,33});
  auto c=p.pin();check(c.has_value());*b=std::move(*c);check(!c->read()&&b->read()==Snapshot{3,33});b.reset();
  std::optional<Pool::Pin> retained;
  {Pool owner({7,77});retained=owner.pin();check(owner.publish(7,88)==S::ok);}
  check(retained->read()==Snapshot{7,77});retained.reset();
  Pool edge({maxv-1,9});check(edge.publish(maxv-1,10)==S::ok);check(edge.publish(maxv,11)==S::exhausted&&edge.read()==Snapshot{maxv,10});
  Pool box({0,0});std::atomic<bool> start=false,done=false;std::atomic<uint64_t> reads=0,stale=0,full=0;
  std::array<std::thread,4> writers;std::array<std::thread,2> readers;
  for(auto& t:writers)t=std::thread([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();for(int i=0;i<10000;){auto v=box.read().version;auto r=box.publish(v,payload(v+1));if(r==S::ok)++i;else if(r==S::stale)++stale;else if(r==S::full){++full;std::this_thread::yield();}else std::abort();}});
  for(auto& t:readers)t=std::thread([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();uint64_t last=0;do{auto pin=box.pin();check(pin.has_value());auto s=pin->read();check(s&&s->version>=last&&s->payload==payload(s->version));std::this_thread::yield();check(pin->read()==s);last=s->version;++reads;}while(!done.load(std::memory_order_acquire));});
  start.store(true,std::memory_order_release);for(auto& t:writers)t.join();done.store(true,std::memory_order_release);for(auto& t:readers)t.join();
  check(box.read()==Snapshot{40000,payload(40000)});std::cout<<"published=40000 stale="<<stale<<" full="<<full<<" retained_reads="<<reads<<"\n";
}
#endif
