// HOST_ONLY: sequentially consistent, fixed-storage escrow metadata reference.
// One operation slot, three epochs, two affine callback IDs, one buffered owner.
// No object memory access, destructor implementation, scheduler or guest ABI.
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <queue>
#include <thread>
#include <unordered_set>
#include <vector>
#ifdef NDEBUG
#error Assertions must be enabled
#endif

using Word = std::uint64_t;
enum class Op { allocate, close, read, reg, cancel, recover, destroy_start,
                destroy_done, retire, begin, finish };
enum class Status { busy, exhausted, allocated, closed, eof, empty, some, stale,
                    registered, started, full, committed, cancelled, recovered,
                    claimed, disposed, retired, invalid };
struct Event { Op op; unsigned gen=0, bit=0; };
struct Result { Status status; unsigned owner=0; };
struct Change { Word word; Result result; };
constexpr unsigned max_generation=3;
constexpr unsigned gen_shift=0, phase_shift=2, issued_shift=5, active_shift=7,
                   closed_shift=9, buffer_shift=10, ledger_shift=12;
constexpr unsigned get(Word w, unsigned shift, unsigned mask) {
    return static_cast<unsigned>((w>>shift)&mask);
}
constexpr Word put(Word w, unsigned shift, unsigned mask, unsigned value) {
    assert(value<=mask);
    return (w&~(Word{mask}<<shift))|(Word{value}<<shift);
}
constexpr unsigned receipt_shift(unsigned g) { return ledger_shift+3*(g-1); }

Change transition(Word old, Event e) {
    Word w=old;
    const unsigned g=get(old,gen_shift,3), phase=get(old,phase_shift,7);
    const unsigned issued=get(old,issued_shift,3), active=get(old,active_shift,3);
    const unsigned closed=get(old,closed_shift,1), buffer=get(old,buffer_shift,3);
    const auto finish=[&](Status s,unsigned owner=0){return Change{w,{s,owner}};};
    const auto set_phase=[&](unsigned p){w=put(w,phase_shift,7,p);};
    const auto receipt=[&](unsigned id,unsigned r){w=put(w,receipt_shift(id),7,r);};
    if(e.op==Op::allocate) {
        if(phase) return finish(Status::busy);
        if(g==max_generation) return finish(Status::exhausted);
        w=put(w,gen_shift,3,g+1);set_phase(1);return finish(Status::allocated);
    }
    if(e.op==Op::close) {
        w=put(w,closed_shift,1,1);if(phase==2)set_phase(3);return finish(Status::closed);
    }
    if(e.op==Op::read) {
        if(!buffer)return finish(closed?Status::eof:Status::empty);
        receipt(buffer,2);w=put(w,buffer_shift,3,0);return finish(Status::some,buffer);
    }
    if(!phase||g!=e.gen)return finish(Status::stale);
    switch(e.op) {
    case Op::reg:
        if(phase==1){set_phase(closed?3:2);return finish(closed?Status::closed:Status::registered);}break;
    case Op::begin:
        if(e.bit>1)return finish(Status::invalid);
        if(phase==2&&!(issued&(1u<<e.bit))){
            w=put(w,issued_shift,3,issued|(1u<<e.bit));w=put(w,active_shift,3,active|(1u<<e.bit));return finish(Status::started);
        }break;
    case Op::finish:
        if(e.bit>1)return finish(Status::invalid);
        if(!(active&(1u<<e.bit)))return finish(Status::stale);
        w=put(w,active_shift,3,active&~(1u<<e.bit));
        if(phase!=2)return finish(Status::stale);
        if(buffer)return finish(Status::full);
        w=put(w,buffer_shift,3,g);receipt(g,1);set_phase(5);return finish(Status::committed);
    case Op::cancel:if(phase==2){set_phase(3);return finish(Status::cancelled);}break;
    case Op::recover:if(phase==3){receipt(g,3);set_phase(5);return finish(Status::recovered);}break;
    case Op::destroy_start:if(phase==3){set_phase(4);return finish(Status::claimed);}break;
    case Op::destroy_done:if(phase==4){receipt(g,4);set_phase(5);return finish(Status::disposed);}break;
    case Op::retire:
        if(phase==5&&!active){set_phase(0);w=put(w,issued_shift,3,0);return finish(Status::retired);}break;
    default:break;
    }
    return finish(Status::invalid);
}
class Slot {
    std::atomic<Word> state;
public:
    explicit Slot(Word w=0):state(w){}
    Word snapshot() const {return state.load();}
    Result step(Event e) {
        Word old=state.load();
        for(;;){
            auto next=transition(old,e);
            // A no-op linearizes at the observed load (or failed-CAS read).
            // Every mutation, including close+reject and commit+publish, is one CAS.
            if(next.word==old||state.compare_exchange_weak(old,next.word))return next.result;
        }
    }
};

// Independent, unpacked abstract ownership ledger and transition oracle.
struct Abstract {
    unsigned gen=0,phase=0,buffer=0;
    bool closed=false;
    std::array<unsigned,2> callbacks{};
    std::array<unsigned,3> ledger{};
};
Abstract unpack(Word w) {
    Abstract a; a.gen=get(w,gen_shift,3);a.phase=get(w,phase_shift,7);
    a.buffer=get(w,buffer_shift,3);a.closed=get(w,closed_shift,1)!=0;
    unsigned issued=get(w,issued_shift,3),active=get(w,active_shift,3);
    assert(!(active&~issued));
    for(unsigned i=0;i<2;i++)a.callbacks[i]=(active&(1u<<i))?1:(issued&(1u<<i))?2:0;
    for(unsigned i=0;i<3;i++)a.ledger[i]=get(w,receipt_shift(i+1),7);
    return a;
}
bool equal(const Abstract& a,const Abstract& b) {
    return a.gen==b.gen&&a.phase==b.phase&&a.buffer==b.buffer&&a.closed==b.closed&&a.callbacks==b.callbacks&&a.ledger==b.ledger;
}
void invariant(const Abstract& a) {
    assert(a.gen<=3&&a.phase<=5&&a.buffer<=a.gen);
    assert(!a.closed||a.phase!=2);
    if(!a.phase)assert(a.callbacks[0]==0&&a.callbacks[1]==0);
    unsigned queued=0;
    for(unsigned i=0;i<3;i++){
        assert(a.ledger[i]<=4);
        if(i>=a.gen)assert(!a.ledger[i]);
        if(i+1<a.gen)assert(a.ledger[i]);
        if(a.ledger[i]==1){assert(a.buffer==i+1);queued++;}
    }
    assert(queued==unsigned(a.buffer!=0));
    if(a.gen)assert((a.phase==0||a.phase==5)==(a.ledger[a.gen-1]!=0));
}
Result oracle(Abstract& a,Event e) {
    const auto status=[](Status s){return Result{s,0};};
    if(e.op==Op::allocate){
        if(a.phase)return status(Status::busy);
        if(a.gen==3)return status(Status::exhausted);
        ++a.gen;a.phase=1;a.callbacks={};return status(Status::allocated);
    }
    if(e.op==Op::close){a.closed=true;if(a.phase==2)a.phase=3;return status(Status::closed);}
    if(e.op==Op::read){
        if(a.buffer){auto id=a.buffer;a.ledger[id-1]=2;a.buffer=0;return {Status::some,id};}
        return status(a.closed?Status::eof:Status::empty);
    }
    if(!a.phase||a.gen!=e.gen)return status(Status::stale);
    if(e.op==Op::reg&&a.phase==1){a.phase=a.closed?3:2;return status(a.closed?Status::closed:Status::registered);}
    if(e.op==Op::begin&&a.phase==2&&a.callbacks.at(e.bit)==0){a.callbacks[e.bit]=1;return status(Status::started);}
    if(e.op==Op::finish){
        if(a.callbacks.at(e.bit)!=1)return status(Status::stale);
        a.callbacks[e.bit]=2;
        if(a.phase!=2)return status(Status::stale);
        if(a.buffer)return status(Status::full);
        a.ledger[a.gen-1]=1;a.buffer=a.gen;a.phase=5;return status(Status::committed);
    }
    if(e.op==Op::cancel&&a.phase==2){a.phase=3;return status(Status::cancelled);}
    if(e.op==Op::recover&&a.phase==3){a.ledger[a.gen-1]=3;a.phase=5;return status(Status::recovered);}
    if(e.op==Op::destroy_start&&a.phase==3){a.phase=4;return status(Status::claimed);}
    if(e.op==Op::destroy_done&&a.phase==4){a.ledger[a.gen-1]=4;a.phase=5;return status(Status::disposed);}
    if(e.op==Op::retire&&a.phase==5&&a.callbacks[0]!=1&&a.callbacks[1]!=1){a.phase=0;a.callbacks={};return status(Status::retired);}
    return status(Status::invalid);
}
void exhaustive() {
    std::vector<Event> events{{Op::allocate},{Op::close},{Op::read}};
    for(unsigned g=1;g<=3;g++){
        for(auto op:{Op::reg,Op::cancel,Op::recover,Op::destroy_start,Op::destroy_done,Op::retire})events.push_back({op,g});
        for(unsigned b=0;b<2;b++)for(auto op:{Op::begin,Op::finish})events.push_back({op,g,b});
    }
    std::vector<Word> states{0};std::unordered_set<Word> seen{0};unsigned long edges=0;
    for(std::size_t i=0;i<states.size();i++)for(auto e:events){
        auto a=unpack(states[i]);invariant(a);auto want=oracle(a,e);
        Slot s(states[i]);auto got=s.step(e);auto w=s.snapshot();auto after=unpack(w);invariant(after);
        assert(got.status==want.status&&got.owner==want.owner&&equal(a,after));
        ++edges;if(seen.insert(w).second)states.push_back(w);
    }
    assert(states.size()==1932&&edges==63756);
    std::printf("NATIVE_ESCROW_REFINEMENT_PASS states=%zu transitions=%lu\n",states.size(),edges);
}
void expect(Slot& s,Event e,Status status){assert(s.step(e).status==status);}
void start(Slot& s,unsigned g){expect(s,{Op::allocate},Status::allocated);expect(s,{Op::reg,g},Status::registered);expect(s,{Op::begin,g,0},Status::started);}
void concurrency(){
    for(unsigned i=0;i<200;i++){
        Slot s;start(s,1);std::atomic<bool> go{false};Result committed{},cancelled{};
        auto wait=[&]{while(!go.load())std::this_thread::yield();};
        std::thread a([&]{wait();committed=s.step({Op::finish,1,0});});
        std::thread b([&]{wait();cancelled=s.step({Op::cancel,1});});
        std::thread c([&]{wait();expect(s,{Op::close},Status::closed);});
        go=true;a.join();b.join();c.join();
        if(committed.status==Status::committed){
            assert(cancelled.status==Status::invalid);auto r=s.step({Op::read});assert(r.status==Status::some&&r.owner==1);
        }else{
            assert(committed.status==Status::stale);assert(cancelled.status==Status::cancelled||cancelled.status==Status::invalid);
            expect(s,{Op::recover,1},Status::recovered);
        }
        expect(s,{Op::read},Status::eof);expect(s,{Op::retire,1},Status::retired);
        expect(s,{Op::allocate},Status::allocated);expect(s,{Op::reg,2},Status::closed);
        auto old=s.snapshot();expect(s,{Op::finish,1,0},Status::stale);assert(s.snapshot()==old);
        expect(s,{Op::destroy_start,2},Status::claimed);expect(s,{Op::retire,2},Status::invalid);
        expect(s,{Op::destroy_done,2},Status::disposed);expect(s,{Op::retire,2},Status::retired);
    }
    // Retire an operation while its committed payload remains in the FIFO.
    Slot s;start(s,1);expect(s,{Op::begin,1,1},Status::started);
    expect(s,{Op::finish,1,0},Status::committed);expect(s,{Op::retire,1},Status::invalid);
    expect(s,{Op::finish,1,1},Status::stale);expect(s,{Op::retire,1},Status::retired);
    start(s,2);auto old=s.snapshot();expect(s,{Op::finish,1,0},Status::stale);assert(s.snapshot()==old);
    expect(s,{Op::finish,2,0},Status::full);auto r=s.step({Op::read});assert(r.status==Status::some&&r.owner==1);
    expect(s,{Op::begin,2,1},Status::started);expect(s,{Op::finish,2,1},Status::committed);
    r=s.step({Op::read});assert(r.status==Status::some&&r.owner==2);expect(s,{Op::retire,2},Status::retired);
    std::puts("NATIVE_ESCROW_RACE_PASS trials=200 deterministic_reuse=1 HOST_ONLY");
}
int main(){exhaustive();concurrency();}
