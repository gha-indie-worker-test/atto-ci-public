// Research-only C++17 Left-Right replay prototype: fixed payload, bounded batch log,
// one writer at a time, fixed reader slots. Sequentially consistent atomics.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <optional>
#include <thread>
#include <utility>
using U=uint64_t;
struct State { U a=0,b=0; friend bool operator==(const State& x,const State& y){return x.a==y.a&&x.b==y.b;} };
enum class Kind: uint8_t { add, set };
struct Op { uint8_t field; Kind kind; U value; };
static constexpr size_t MAX_LOG=8, READERS=8;
struct Batch { std::array<Op,MAX_LOG> ops{}; size_t size=0; };
static bool apply(State& s,const Batch& batch){
 if(batch.size==0||batch.size>MAX_LOG)return false;
 State next=s;
 for(size_t i=0;i<batch.size;i++){
  const auto& op=batch.ops[i]; U& cell=op.field==0?next.a:next.b;
  if(op.field>1)return false;
  if(op.kind==Kind::set)cell=op.value;
  else if(op.kind==Kind::add){if(op.value>UINT64_MAX-cell)return false;cell+=op.value;}
  else return false;
 }
 s=next;return true;
}
static U rng(U& x){x^=x<<13;x^=x>>7;x^=x<<17;return x;}
class Replay {
 static constexpr auto SC=std::memory_order_seq_cst;
 struct alignas(64) ReaderSlot { std::atomic<U> token{0}; };
 std::array<ReaderSlot,READERS> readers_{};
 std::atomic<U> generation_{0}; std::atomic_flag writer_=ATOMIC_FLAG_INIT;
 std::array<State,2> slots_{}; Batch pending_{}; bool has_pending_=false;
public:
 enum class Result { ok,busy,invalid,exhausted };
 class Guard {
  Replay* owner_; size_t id_; U generation_; friend class Replay;
  Guard(Replay* p,size_t id,U gen):owner_(p),id_(id),generation_(gen){}
 public:
  Guard(const Guard&)=delete; Guard& operator=(const Guard&)=delete;
  Guard(Guard&& g) noexcept:owner_(std::exchange(g.owner_,nullptr)),id_(g.id_),generation_(g.generation_){}
  Guard& operator=(Guard&&)=delete;
  ~Guard(){if(owner_)owner_->readers_[id_].token.store(0,SC);}
  State snapshot()const{assert(owner_);return owner_->slots_[generation_%2];}
  U generation()const{assert(owner_);return generation_;}
 };
 Replay()=default; Replay(const Replay&)=delete; Replay& operator=(const Replay&)=delete;
 ~Replay(){for(auto& r:readers_)assert(r.token.load(SC)==0);}
 std::optional<Guard> read(size_t id){
  if(id>=READERS)return std::nullopt;
  U g=generation_.load(SC),empty=0;auto& token=readers_[id].token;
  if(!token.compare_exchange_strong(empty,g+1,SC,SC))return std::nullopt;
  if(generation_.load(SC)!=g){token.store(0,SC);return std::nullopt;}
  return Guard(this,id,g);
 }
 // Pass by value so post-entry caller mutation cannot alter the admitted log.
 // Caller must not concurrently mutate the source Batch while the argument is copied.
 Result publish(Batch batch){
  if(batch.size==0||batch.size>MAX_LOG)return Result::invalid;
  if(writer_.test_and_set(SC))return Result::busy;
  struct Unlock{std::atomic_flag& f;~Unlock(){f.clear(SC);}} unlock{writer_};
  U g=generation_.load(SC);if(g==UINT64_MAX-1)return Result::exhausted;
  size_t old=(g+1)%2;
  for(auto& reader:readers_){U t=reader.token.load(SC);if(t && ((t-1)%2)==old)return Result::busy;}
  // Catch replay corruption before accepting the next update.
  if(has_pending_){State replayed=slots_[old];if(!apply(replayed,pending_)||!(replayed==slots_[g%2]))return Result::invalid;slots_[old]=replayed;has_pending_=false;}
  State candidate=slots_[old];if(!apply(candidate,batch))return Result::invalid;
  slots_[old]=candidate;pending_=batch;has_pending_=true;
  generation_.store(g+1,SC);return Result::ok;
 }
};
static Batch batch_add(U a,U b){Batch x;x.size=2;x.ops[0]={0,Kind::add,a};x.ops[1]={1,Kind::add,b};return x;}
static void deterministic(){
 Replay r;Batch too_big;too_big.size=MAX_LOG+1;assert(r.publish(too_big)==Replay::Result::invalid);
 Batch invalid;invalid.size=2;invalid.ops[0]={0,Kind::add,2};invalid.ops[1]={9,Kind::add,1};assert(r.publish(invalid)==Replay::Result::invalid);
 auto old=r.read(0);assert(old&&old->snapshot()==State{});
 auto x=batch_add(2,3);assert(r.publish(x)==Replay::Result::ok);
 auto current=r.read(1);assert((current&&current->snapshot()==State{2,3}));
 assert(r.publish(x)==Replay::Result::busy);old.reset();
 Batch order;order.size=2;order.ops[0]={0,Kind::set,10};order.ops[1]={0,Kind::add,5};assert(r.publish(order)==Replay::Result::ok);
 assert((current->snapshot()==State{2,3}));current.reset();
 auto now=r.read(0);assert((now&&now->snapshot()==State{15,3}));
}
static std::optional<U> eval_field(U base,const Batch& b,unsigned field,size_t end){
 size_t last_set=0;bool has_set=false;U value=base;
 for(size_t i=0;i<end;i++)if(b.ops[i].field==field&&b.ops[i].kind==Kind::set){last_set=i;has_set=true;value=b.ops[i].value;}
 for(size_t i=has_set?last_set+1:0;i<end;i++)if(b.ops[i].field==field){
  if(b.ops[i].kind!=Kind::add)return std::nullopt;
  if(UINT64_MAX-value<b.ops[i].value)return std::nullopt;
  value+=b.ops[i].value;
 }
 return value;
}
static std::optional<State> oracle(State base,const Batch& b){
 if(b.size==0||b.size>MAX_LOG)return std::nullopt;
 for(size_t i=0;i<b.size;i++)if(b.ops[i].field>1||(b.ops[i].kind!=Kind::add&&b.ops[i].kind!=Kind::set))return std::nullopt;
 // Check every prefix independently, so overflow cannot be hidden by a later set.
 for(size_t end=1;end<=b.size;end++)for(unsigned field=0;field<2;field++)
  if(!eval_field(field==0?base.a:base.b,b,field,end))return std::nullopt;
 auto a=eval_field(base.a,b,0,b.size),bb=eval_field(base.b,b,1,b.size);
 if(!a||!bb)return std::nullopt;
 return State{*a,*bb};
}
static void variable_batch_differential(){
 Replay r;State expected{};U generation=0,seed=0x9abc7812,ok=0,denied=0;
 constexpr U cases=20000;
 for(U n=0;n<cases;n++){
  Batch b;b.size=1+rng(seed)%(MAX_LOG+2);
  for(size_t i=0;i<(b.size<MAX_LOG?b.size:MAX_LOG);i++){U v=rng(seed);b.ops[i].field=(v%17==0)?9:static_cast<uint8_t>(v%2);b.ops[i].kind=(v&8)?Kind::set:Kind::add;b.ops[i].value=(v%31==0)?UINT64_MAX:v%50;}
  auto old=r.read(0);assert(old&&old->snapshot()==expected&&old->generation()==generation);
  auto want=oracle(expected,b);auto got=r.publish(b);assert(old->snapshot()==expected);
  if(want){assert(got==Replay::Result::ok);expected=*want;++generation;++ok;}
  else {assert(got==Replay::Result::invalid);++denied;}
  auto latest=r.read(1);assert(latest&&latest->snapshot()==expected&&latest->generation()==generation);
 }
 assert(ok>0&&denied>0&&ok+denied==cases);
 std::printf("VARIABLE_BATCH cases=%llu accepted=%llu rejected=%llu\\n",(unsigned long long)cases,(unsigned long long)ok,(unsigned long long)denied);
}
static void multiwriter_stress(){
 Replay r;std::atomic<bool> start{false};std::atomic<U> accepted{0},busy{0},invalid{0},sum_a{0},sum_b{0};
 constexpr unsigned WRITERS=4;constexpr U EACH=10000;
 std::array<std::thread,WRITERS> writers;
 for(unsigned id=0;id<WRITERS;id++)writers[id]=std::thread([&,id]{U seed=0xabcde123ULL+id*0x10203ULL;while(!start.load())std::this_thread::yield();for(U n=0;n<EACH;){U a=1+(rng(seed)%3),b=1+(rng(seed)%5);Batch x=batch_add(a,b);auto res=r.publish(x);if(res==Replay::Result::ok){++n;++accepted;sum_a.fetch_add(a);sum_b.fetch_add(b);}else if(res==Replay::Result::busy){++busy;std::this_thread::yield();}else{++invalid;assert(false&&"unexpected writer result");}}});
 std::array<std::thread,4> readers;std::atomic<bool> done{false};std::array<U,4> counts{};
 for(size_t id=0;id<readers.size();id++)readers[id]=std::thread([&,id]{while(!start.load())std::this_thread::yield();do{auto g=r.read(id);if(g){auto s=g->snapshot();assert(s.a<=WRITERS*EACH*3);assert(s.b<=WRITERS*EACH*5);++counts[id];}}while(!done.load());});
 start.store(true);for(auto& t:writers)t.join();done.store(true);for(auto& t:readers)t.join();
 auto final=r.read(0);assert(final&&final->generation()==WRITERS*EACH);State s=final->snapshot();U total=accepted.load();assert(total==WRITERS*EACH);assert(s.a==sum_a.load()&&s.b==sum_b.load());U nr=0;for(auto n:counts){assert(n>0);nr+=n;}
 std::printf("MULTIWRITER publications=%llu reads=%llu writer_busy=%llu invalid=%llu final=(%llu,%llu)\\n",(unsigned long long)total,(unsigned long long)nr,(unsigned long long)busy.load(),(unsigned long long)invalid.load(),(unsigned long long)s.a,(unsigned long long)s.b);
}
int main(){deterministic();variable_batch_differential();multiwriter_stress();}
