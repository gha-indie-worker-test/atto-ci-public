// Host-only reference: owner retirement plus last-ticket heap destruction.
#include <atomic>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>
#include <utility>
void check(bool b){if(!b)std::abort();}
struct Census { std::atomic<unsigned> allocated{0}, destroyed{0}; };
struct Payload {
    Census& count;
    explicit Payload(Census& c):count(c){++count.allocated;}
    ~Payload(){++count.destroyed;}
    unsigned read()const{return 42;}
};
struct Control {
    std::mutex gate;
    std::unique_ptr<Payload> storage;
    bool retired=false;
    unsigned ops=0,pins=0;
    explicit Control(Census& c):storage(std::make_unique<Payload>(c)){}
    void collect(){if(retired && !ops && !pins)storage.reset();}
};
class Endpoint;
class Ticket {
    friend class Endpoint;
    std::shared_ptr<Control> c;
    bool pin;
    Ticket(const std::shared_ptr<Control>& p,bool k):c(p),pin(k){}
public:
    Ticket(const Ticket&)=delete; Ticket& operator=(const Ticket&)=delete;
    Ticket(Ticket&&)=default; Ticket& operator=(Ticket&&)=delete;
    ~Ticket(){reset();}
    void reset(){auto p=std::move(c);if(!p)return;std::lock_guard lock(p->gate);auto& n=pin?p->pins:p->ops;check(n>0&&p->storage);--n;p->collect();}
    std::optional<unsigned> read()const{if(!c)return {};std::lock_guard lock(c->gate);check(bool(c->storage));return c->storage->read();}
    std::optional<Ticket> acquire_pin()const{if(!c||pin)return {};std::lock_guard lock(c->gate);if(c->retired||c->pins==2)return {};check(bool(c->storage));++c->pins;return Ticket(c,true);}
};
class Endpoint {
    std::shared_ptr<Control> c;
public:
    explicit Endpoint(Census& count):c(std::make_shared<Control>(count)){}
    Endpoint(const Endpoint&)=delete; Endpoint& operator=(const Endpoint&)=delete;
    ~Endpoint(){retire();}
    void retire(){std::lock_guard lock(c->gate);c->retired=true;c->collect();}
    std::optional<Ticket> begin(){std::lock_guard lock(c->gate);if(c->retired||c->ops==2)return {};check(bool(c->storage));++c->ops;return Ticket(c,false);}
};
int main(){
    Census count;
    {std::optional<Ticket> op,pin;{Endpoint e(count);op.emplace(std::move(*e.begin()));pin.emplace(std::move(*op->acquire_pin()));}check(count.destroyed==0&&op->read()==42&&pin->read()==42);op.reset();check(count.destroyed==0);pin.reset();check(count.destroyed==1);}
    {Endpoint e(count);e.retire();check(count.destroyed==2&&!e.begin());e.retire();check(count.destroyed==2);}
    unsigned admitted=0,rejected=0;
    for(unsigned i=0;i<300;++i){Endpoint e(count);auto op=e.begin();auto pin=op->acquire_pin();auto before=count.destroyed.load();std::atomic<bool> start=false;
        std::thread a([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();check(op->read()==42);op.reset();});
        std::thread b([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();check(pin->read()==42);pin.reset();});
        std::thread r([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();e.retire();});
        std::thread n([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();auto t=e.begin();if(t){++admitted;check(t->read()==42);}else ++rejected;});
        start.store(true,std::memory_order_release);a.join();b.join();r.join();n.join();check(count.destroyed==before+1&&!e.begin());e.retire();check(count.destroyed==before+1);
    }
    check(count.allocated==302&&count.destroyed==302&&admitted+rejected==300);
    std::cout<<"races=300 allocated="<<count.allocated<<" destroyed="<<count.destroyed<<" admission_won="<<admitted<<" admission_rejected="<<rejected<<'\n';
}
