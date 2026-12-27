// Stable shared control; reclaim inline storage only after retirement, ops and pins drain.
// Endpoint object itself must be kept alive during its own member calls.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>
#include <utility>
void require(bool b){if(!b)std::abort();}
struct Control {
    std::mutex gate;
    std::optional<std::uint64_t> storage{42};
    bool retired=false;
    unsigned ops=0,pins=0;
};
class Endpoint;
class Pin {
    friend class Operation;
    std::shared_ptr<Control> c;
    explicit Pin(const std::shared_ptr<Control>& p):c(p){}
public:
    Pin(const Pin&)=delete;Pin& operator=(const Pin&)=delete;
    Pin(Pin&&)=default;Pin& operator=(Pin&&)=delete;
    ~Pin(){reset();}
    void reset(){auto p=std::move(c);if(p){std::lock_guard lock(p->gate);require(p->pins>0&&p->storage.has_value());--p->pins;}}
    std::optional<std::uint64_t> read()const{if(!c)return {};std::lock_guard lock(c->gate);require(c->storage.has_value());return c->storage;}
};
class Operation {
    friend class Endpoint;
    std::shared_ptr<Control> c;
    explicit Operation(const std::shared_ptr<Control>& p):c(p){}
public:
    Operation(const Operation&)=delete;Operation& operator=(const Operation&)=delete;
    Operation(Operation&&)=default;Operation& operator=(Operation&&)=delete;
    ~Operation(){reset();}
    void reset(){auto p=std::move(c);if(p){std::lock_guard lock(p->gate);require(p->ops>0&&p->storage.has_value());--p->ops;}}
    std::optional<Pin> pin()const{if(!c)return {};std::lock_guard lock(c->gate);if(c->retired||c->pins==2)return {};require(c->storage.has_value());++c->pins;return Pin(c);}
    std::optional<std::uint64_t> read()const{if(!c)return {};std::lock_guard lock(c->gate);require(c->storage.has_value());return c->storage;}
};
class Endpoint {
    std::shared_ptr<Control> c=std::make_shared<Control>();
public:
    std::optional<Operation> begin()const{std::lock_guard lock(c->gate);if(c->retired||c->ops==2)return {};require(c->storage.has_value());++c->ops;return Operation(c);}
    void retire()const{std::lock_guard lock(c->gate);c->retired=true;}
    bool reclaim()const{std::lock_guard lock(c->gate);if(!c->retired||c->ops||c->pins||!c->storage)return false;c->storage.reset();return true;}
};
int main(){
    {Endpoint e;require(!e.reclaim());auto a=e.begin(),b=e.begin();require(a&&b&&!e.begin());auto p=a->pin(),q=b->pin();require(p&&q&&!a->pin());e.retire();require(!e.begin()&&!a->pin()&&!e.reclaim());a->reset();b->reset();require(!e.reclaim()&&p->read()==42&&q->read()==42);p->reset();require(!e.reclaim());q->reset();require(e.reclaim()&&!e.reclaim()&&!e.begin());}
    {std::optional<Operation> op;std::optional<Pin> pin;{Endpoint e;op.emplace(std::move(*e.begin()));pin.emplace(std::move(*op->pin()));e.retire();}require(op->read()==42&&pin->read()==42);op.reset();require(pin->read()==42);pin.reset();}
    unsigned before=0,after=0;
    for(int i=0;i<500;++i){Endpoint e;auto op=e.begin();auto pin=op->pin();e.retire();require(!e.reclaim());std::atomic<bool> start=false;bool won=false;
        std::thread a([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();require(op->read()==42);op.reset();});
        std::thread b([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();require(pin->read()==42);pin.reset();});
        std::thread r([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();won=e.reclaim();});
        start.store(true,std::memory_order_release);a.join();b.join();r.join();if(won){++before;require(!e.reclaim());}else{++after;require(e.reclaim());}require(!e.begin());
    }
    std::cout<<"races=500 reclaimed_during_race="<<before<<" reclaimed_after_join="<<after<<"\n";
}
