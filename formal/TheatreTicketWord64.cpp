// Host-only bounded two-slot ledger; no payload lifetime or runtime qualification.
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <new>
#include <set>
#include <string>
#include <vector>
using W=std::uint64_t;
constexpr unsigned max_epoch=(1u<<26)-1;
struct Slot { unsigned epoch=0,phase=0,mask=0; };
struct State { bool closed=false; std::array<unsigned,2> free{1,1}; std::array<Slot,2> slots{}; };
enum class Op { close,reserve,commit,cancel,recycle,settle };
enum class Result { rejected,closed,reserved,committed,cancelled,delivered,discarded };
struct Action { Op op; unsigned slot=0,epoch=0,arg=0; };
constexpr std::array names{"close","reserve","commit","cancel","recycle","settle"};
constexpr std::array results{"REJECTED","CLOSED","RESERVED","COMMITTED","CANCELLED","DELIVERED","DISCARDED"};
void check(bool v) { if(!v) std::abort(); }
constexpr bool bit(unsigned mask,unsigned i){return (mask&(1u<<i))!=0;}
constexpr W pack(State s){W w=W(s.closed)|(W(s.free[0])<<1)|(W(s.free[1])<<2);for(unsigned i=0;i<2;i++){auto p=s.slots[i];w|=(W(p.epoch)|(W(p.phase)<<26)|(W(p.mask)<<28))<<(3+30*i);}return w;}
constexpr State unpack(W w){State s;s.closed=w&1;s.free={unsigned((w>>1)&1),unsigned((w>>2)&1)};for(unsigned i=0;i<2;i++){W p=w>>(3+30*i);s.slots[i]={unsigned(p&max_epoch),unsigned((p>>26)&3),unsigned((p>>28)&3)};}return s;}
void invariant(State s){for(unsigned i=0;i<2;i++){unsigned debt=0;for(auto p:s.slots)debt+=bit(p.mask,i);check(s.free[i]<=1&&s.free[i]+debt==1);auto p=s.slots[i];check(p.epoch<=max_epoch&&p.phase<=2&&((p.phase==0)==(p.mask==0)));}}
Result apply(State& s,Action a,unsigned limit) noexcept {
 if(a.op==Op::close){if(s.closed)return Result::rejected;s.closed=true;return Result::closed;}
 if(a.slot>=2)return Result::rejected;
 auto& p=s.slots[a.slot];
 if(a.op==Op::reserve){if(s.closed||p.phase||p.epoch>=limit||a.arg<1||a.arg>3)return Result::rejected;for(unsigned i=0;i<2;i++)if(bit(a.arg,i)&&!s.free[i])return Result::rejected;p={p.epoch+1,1,a.arg};for(unsigned i=0;i<2;i++)if(bit(p.mask,i))--s.free[i];return Result::reserved;}
 if(a.epoch!=p.epoch)return Result::rejected;
 if(a.op==Op::commit&&p.phase==1&&!s.closed){p.phase=2;return Result::committed;}
 if(a.op==Op::cancel&&p.phase==1){for(unsigned i=0;i<2;i++)if(bit(p.mask,i))++s.free[i];p.phase=0;p.mask=0;return Result::cancelled;}
 if(a.op==Op::settle&&p.phase==2&&a.arg<2&&bit(p.mask,a.arg)){++s.free[a.arg];p.mask&=~(1u<<a.arg);if(!p.mask)p.phase=0;return s.closed?Result::discarded:Result::delivered;}
 return Result::rejected;
}
struct Ledger { std::atomic<W> word{pack(State{})};
 Result run(Action a,unsigned limit=max_epoch) noexcept {W old=word.load(std::memory_order_acquire);for(;;){State s=unpack(old);auto r=apply(s,a,limit);if(r==Result::rejected)return r;if(word.compare_exchange_weak(old,pack(s),std::memory_order_acq_rel,std::memory_order_acquire))return r;}}
};
// Count ordinary C++ new/new[] calls on the single-thread hot-path witness only.
static std::atomic<unsigned long long> allocations{0};
void* operator new(std::size_t n){allocations.fetch_add(1,std::memory_order_relaxed);if(void* p=std::malloc(n?n:1))return p;throw std::bad_alloc();}
void* operator new[](std::size_t n){return ::operator new(n);}
void operator delete(void* p) noexcept {std::free(p);} void operator delete[](void* p) noexcept {std::free(p);}
void operator delete(void* p,std::size_t) noexcept {std::free(p);} void operator delete[](void* p,std::size_t) noexcept {std::free(p);}
std::string encode(State s){std::string r=std::to_string(s.closed)+","+std::to_string(s.free[0])+","+std::to_string(s.free[1]);for(auto p:s.slots)r+=","+std::to_string(p.epoch)+","+std::to_string(p.phase)+","+std::to_string(p.mask);return r;}
void differential(){std::vector<Action> actions{{Op::close}};for(unsigned i=0;i<2;i++){for(unsigned m=1;m<=3;m++)actions.push_back({Op::reserve,i,0,m});for(unsigned e=1;e<=3;e++){for(auto op:{Op::commit,Op::cancel,Op::recycle})actions.push_back({op,i,e});for(unsigned j=0;j<2;j++)actions.push_back({Op::settle,i,e,j});}}
 Ledger l;std::vector<W> todo{pack(State{})};std::set<W> seen{todo[0]};std::set<std::string> rows;
 for(std::size_t i=0;i<todo.size();i++){W old=todo[i];for(auto a:actions){l.word.store(old,std::memory_order_relaxed);auto r=l.run(a,2);W next=l.word.load();invariant(unpack(next));check(pack(unpack(next))==next);rows.insert(encode(unpack(old))+"|"+names[unsigned(a.op)]+","+std::to_string(a.slot)+","+std::to_string(a.epoch)+","+std::to_string(a.arg)+"|"+results[unsigned(r)]+"|"+encode(unpack(next)));if(seen.insert(next).second)todo.push_back(next);}}
 check(seen.size()==226&&rows.size()==8362);for(auto& row:rows)std::cout<<row<<'\n';}
int main(int argc,char** argv){if(argc==2&&std::string(argv[1])=="--differential"){differential();return 0;}Ledger l;check(l.word.is_lock_free());
 // Exercise both slots at the epoch boundary, with stale and exhausted admissions.
 unsigned boundary=0;for(unsigned i=0;i<2;i++){for(unsigned m=1;m<=3;m++){State s;s.slots[i].epoch=max_epoch-1;l.word.store(pack(s));check(l.run({Op::reserve,i,0,m})==Result::reserved);W live=l.word.load();check(l.run({Op::cancel,i,max_epoch-1})==Result::rejected&&l.word.load()==live);check(l.run({Op::cancel,i,max_epoch})==Result::cancelled);W terminal=l.word.load();check(l.run({Op::reserve,i,0,m})==Result::rejected&&l.word.load()==terminal);invariant(unpack(terminal));boundary+=4;}}
 l.word.store(pack(State{}));auto before=allocations.load();constexpr unsigned rounds=250000;for(unsigned e=1;e<=rounds;e++){check(l.run({Op::reserve,0,0,3})==Result::reserved);check(l.run({Op::commit,0,e})==Result::committed);check(l.run({Op::settle,0,e,0})==Result::delivered);check(l.run({Op::settle,0,e,1})==Result::delivered);}auto after=allocations.load();check(before==after);invariant(unpack(l.word.load()));std::cout<<"lock_free_word=1 epoch_bits=26 boundary_operations="<<boundary<<" hot_operations="<<4*rounds<<" ordinary_new_calls="<<after-before<<'\n';}
