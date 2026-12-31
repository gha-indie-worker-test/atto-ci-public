// Standalone host witness; not an Atto runtime implementation.
#include <atomic>
#include <barrier>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <memory>
#include <string>
#include <thread>
#include <vector>
struct State { int g,a,b; bool seen; bool operator==(const State&) const = default; };
struct Op { int k,g,i,v; };
struct Result { State s; std::string reply; };
struct Event { unsigned begin{},end{}; std::string reply; };
Result spec(State s,Op o){
 if(o.g!=s.g)return {s,"rejected"};
 if(o.k==0&&(o.i==0?s.a:s.b)==-1){if(o.i==0)s.a=o.v;else s.b=o.v;return {s,"published"};}
 if(o.k==1&&!s.seen&&s.a>=0&&s.b>=0){s.seen=true;return {s,"observed:"+std::to_string(s.a)+","+std::to_string(s.b)};}
 if(o.k==2&&s.seen&&s.g<2)return {{s.g+1,-1,-1,false},"restarted"};
 return {s,"rejected"};
}
struct Ledger{
 std::atomic<std::shared_ptr<const State>> cell;
 explicit Ledger(State s):cell(std::make_shared<const State>(s)){}
 std::string apply(Op o){
  auto s=cell.load();
  for(;;){
   if(s->g!=o.g)return "rejected";
   State next=*s;std::string reply;
   switch(o.k){
    case 0:if(o.i==0&&s->a==-1)next.a=o.v;else if(o.i==1&&s->b==-1)next.b=o.v;else return "rejected";reply="published";break;
    case 1:if(s->seen||s->a<0||s->b<0)return "rejected";next.seen=true;reply="observed:"+std::to_string(s->a)+","+std::to_string(s->b);break;
    case 2:if(!s->seen||s->g>=2)return "rejected";next={s->g+1,-1,-1,false};reply="restarted";break;
    default:assert(false);return "invalid";
   }
   auto desired=std::make_shared<const State>(next);
   if(cell.compare_exchange_strong(s,desired))return reply;
  }
 }
};
bool serial(State init,State end,Op a,Op b,const Event& x,const Event& y){
 if(y.end<x.begin)return false;
 auto p=spec(init,a),q=spec(p.s,b);
 return x.reply==p.reply&&y.reply==q.reply&&end==q.s;
}
int main(){
 // Reuse two actual worker threads across all cases.
 std::vector<State> states;std::vector<Op> xs,ys;
 for(int g=0;g<=2;++g)for(int a=-1;a<=2;++a)for(int b=-1;b<=2;++b)for(bool seen:{false,true}){
  if(seen&&(a<0||b<0))continue;
  std::vector<Op> ops;
  for(int i=0;i<2;++i)for(int v=0;v<3;++v)ops.push_back({0,g,i,v});
  ops.insert(ops.end(),{{1,g,0,0},{2,g,0,0},{0,g-1,0,1},{0,g+1,1,2},{1,g-1,0,0},{2,g-1,0,0}});
  for(auto x:ops)for(auto y:ops){states.push_back({g,a,b,seen});xs.push_back(x);ys.push_back(y);}
 }
 assert(states.size()==10800);
 std::barrier start(3),overlap(2),done(3);
 std::atomic<unsigned> clock{0};std::unique_ptr<Ledger> ledger;
 Event events[2];
 auto work=[&](int i){
  for(std::size_t k=0;k<states.size();++k){
   start.arrive_and_wait();
   Event e;e.begin=++clock;overlap.arrive_and_wait();
   e.reply=ledger->apply(i==0?xs[k]:ys[k]);e.end=++clock;events[i]=std::move(e);
   done.arrive_and_wait();
  }
 };
 std::jthread a(work,0),b(work,1);
 for(std::size_t k=0;k<states.size();++k){
  ledger=std::make_unique<Ledger>(states[k]);clock=0;start.arrive_and_wait();done.arrive_and_wait();
  const auto end=*ledger->cell.load();
  assert(serial(states[k],end,xs[k],ys[k],events[0],events[1])||serial(states[k],end,ys[k],xs[k],events[1],events[0]));
  Event bad=events[0];bad.reply="impossible";
  assert(!serial(states[k],end,xs[k],ys[k],bad,events[1])&&!serial(states[k],end,ys[k],xs[k],events[1],bad));
 }
 a.join();b.join();
 std::cout<<"CPP_LEDGER_PASS histories=10800 negativeControls=10800 workers=2\n";
}
