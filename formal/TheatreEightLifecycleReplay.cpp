// Independent host-only C++ atomic ledger and portable serial adapter.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <optional>
#include <sstream>
#include <string>
#include <utility>
using W=std::uint64_t;
void check(bool b){if(!b)std::abort();}
class Ledger {
    static constexpr W mask=(W{1}<<20)-1, identity=(W{1}<<40)-1;
    static constexpr W phase=W{3}<<40,writing=W{1}<<40,ready=W{2}<<40,closed=W{1}<<42,issued=W{255}<<44,pins=W{255}<<52;
    std::atomic<W> state{1};
    std::array<W,8> data{};
    template<class F> bool change(F f) noexcept {
        W old=state.load(std::memory_order_acquire);
        for(;;){auto next=f(old);if(!next)return false;if(state.compare_exchange_weak(old,*next,std::memory_order_acq_rel,std::memory_order_acquire))return true;}
    }
    void release(W id,unsigned i) noexcept {W b=W{1}<<(52+i);check(change([&](W s)->std::optional<W>{if((s&identity)!=id||(s&phase)!=ready||!(s&b))return {};return s&~b;}));}
public:
    class Ticket {friend class Ledger;const Ledger* owner;W id;Ticket(const Ledger* l,W v):owner(l),id(v){} };
    class Pin {
        friend class Ledger;
        Ledger* owner=nullptr;W id=0;unsigned i=0;
        Pin(Ledger* l,W v,unsigned n):owner(l),id(v),i(n){}
    public:
        Pin()=default;Pin(const Pin&)=delete;Pin& operator=(const Pin&)=delete;
        Pin(Pin&& p) noexcept:owner(std::exchange(p.owner,nullptr)),id(p.id),i(p.i){}
        Pin& operator=(Pin&& p) noexcept{if(this!=&p){reset();owner=std::exchange(p.owner,nullptr);id=p.id;i=p.i;}return *this;}
        ~Pin(){reset();}
        void reset() noexcept{if(auto* p=std::exchange(owner,nullptr))p->release(id,i);}
        explicit operator bool() const noexcept{return owner!=nullptr;}
        W read() const{check(owner!=nullptr);return owner->data[7];}
    };
    std::optional<Ticket> publish(W base){
        W id=0;if(!change([&](W s)->std::optional<W>{if((s&(phase|closed))||((s>>20)&mask)==mask)return {};W next=(s+(W{1}<<20))|writing;id=next&identity;return next;}))return {};
        for(unsigned i=0;i<8;i++)data[i]=base+i;
        bool ok=false;check(change([&](W s)->std::optional<W>{check((s&identity)==id&&(s&phase)==writing);ok=!(s&closed);return (s&~phase)|(ok?ready:0);}));
        if(!ok)return {};
        return Ticket(this,id);
    }
    Pin acquire(const std::optional<Ticket>& t,unsigned i){
        if(!t||t->owner!=this||i>=8)return {};
        W b=W{1}<<(44+i),p=W{1}<<(52+i);
        if(!change([&](W s)->std::optional<W>{if((s&identity)!=t->id||(s&phase)!=ready||(s&(closed|b)))return {};return s|b|p;}))return {};
        return Pin(this,t->id,i);
    }
    void close(){state.fetch_or(closed,std::memory_order_acq_rel);}
    bool retire(){return change([](W s)->std::optional<W>{if((s&phase)!=ready||(s&pins)||(!(s&closed)&&(s&issued)!=issued))return {};return s&~(phase|issued);});}
    bool rotate(){return change([](W s)->std::optional<W>{if(!(s&closed)||(s&phase)||(s&mask)==mask)return {};return (s&mask)+1;});}
};
int main(){
 std::optional<Ledger> ledger;Ledger foreign_ledger;auto foreign=foreign_ledger.publish(999);std::optional<Ledger::Ticket> current,previous;std::array<Ledger::Pin,8> pins;std::string line;unsigned count=0;
 while(std::getline(std::cin,line)){
  std::istringstream in(line);std::string op,result="DENIED";in>>op;W arg=0;
  if(op=="reset"){for(auto& p:pins)p.reset();current.reset();previous.reset();ledger.emplace();result="RESET";}
  else {check(ledger.has_value());auto& l=*ledger;
  if(op=="publish"){check(bool(in>>arg));if(auto t=l.publish(arg)){previous=current;current=t;result="OK";}}
  else if(op=="close"){l.close();result="OK";}
  else if(op=="retire"){if(l.retire())result="OK";}
  else if(op=="rotate"){if(l.rotate())result="OK";}
  else {check(bool(in>>arg)&&arg<8);auto i=unsigned(arg);
   if(op=="acquire"||op=="stale"||op=="foreign"){auto p=l.acquire(op=="acquire"?current:op=="stale"?previous:foreign,i);if(p){check(!pins[i]);pins[i]=std::move(p);result="OK";}}
   else if(op=="read"){if(pins[i])result=std::to_string(pins[i].read());}
   else if(op=="release"){if(pins[i]){pins[i].reset();pins[i].reset();result="OK";}}
   else check(false);
  }
  }
  std::cout<<count++<<'|'<<line<<'|'<<result<<'\n';
 }
}
