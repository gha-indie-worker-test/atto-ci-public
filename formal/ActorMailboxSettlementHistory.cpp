// Standalone bounded reference: no production mailbox, payload or allocator proof.
#include <algorithm>
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <thread>
using U = std::uint64_t;
constexpr U max_epoch = (U{1} << 61) - 1;
enum Kind { Send, Cancel, Deliver, Close };
struct Op { Kind kind; U receipt; bool auth; };
struct State { U epoch; unsigned phase; bool closed; };
struct Event { Op op; unsigned begin, end; bool ok; };
using History = std::array<Event, 3>;
U pack(State s) { return (s.epoch << 3) | (s.closed ? 4 : 0) | s.phase; }
State unpack(U w) { return {w >> 3, unsigned(w & 3), bool(w & 4)}; }
void require(bool b) { if (!b) throw std::runtime_error("history check failed"); }
// CAS prototype. One word contains all logical state; no separate publication.
bool apply(std::atomic<U>& word, Op op) {
    U old = word.load();
    for (;;) {
        U next = old;
        if (!op.auth) return false;
        switch (op.kind) {
        case Send:
            if ((old & 7) != 0 || (old >> 3) == max_epoch) return false;
            next = old + 9; break;
        case Cancel: case Deliver:
            if ((old & 3) != 1 || (old >> 3) != op.receipt) return false;
            next = (old & ~U{3}) | (op.kind == Deliver ? 2 : 0); break;
        case Close:
            if (old & 4) return false;
            next = old | 4; break;
        }
        if (word.compare_exchange_weak(old, next)) return true;
    }
}
// Independent structured sequential oracle, not the CAS transition function.
bool sequential(State& s, Op o) {
    if (!o.auth) return false;
    if (o.kind == Close) { if (s.closed) return false; s.closed = true; return true; }
    if (o.kind == Send) {
        if (s.closed || s.phase != 0 || s.epoch >= max_epoch) return false;
        ++s.epoch; s.phase = 1; return true;
    }
    if (s.phase != 1 || o.receipt != s.epoch) return false;
    s.phase = o.kind == Cancel ? 0 : 2;
    return true;
}
bool linearizable(State initial, const History& h, U final) {
    std::array<unsigned,3> order{0,1,2};
    do {
        State s = initial; bool valid = true;
        for (unsigned i=0;i<3 && valid;++i) {
            for (unsigned j=i+1;j<3;++j)
                if (h[order[j]].end < h[order[i]].begin) valid = false;
            if (sequential(s,h[order[i]].op) != h[order[i]].ok) valid = false;
        }
        if (valid && pack(s)==final) return true;
    } while (std::next_permutation(order.begin(),order.end()));
    return false;
}
int main() {
    const Op c{Cancel,7,true}, d{Deliver,7,true}, s{Send,0,true}, x{Close,0,true};
    const Op stale{Cancel,6,true}, denied{Deliver,7,false};
    const std::array<State,8> starts{{{7,1,false},{7,1,false},{7,1,false},{7,0,false},
        {7,1,true},{max_epoch,0,false},{7,1,false},{7,1,false}}};
    const std::array<std::array<Op,3>,8> ops{{{c,d,x},{c,c,d},{c,s,stale},{s,x,s},
        {c,d,s},{s,s,x},{denied,c,d},{x,x,d}}};
    unsigned histories=0;
    for (unsigned k=0;k<starts.size();++k) for(unsigned round=0;round<128;++round) {
        std::atomic<U> word{pack(starts[k])}; std::atomic<unsigned> clock{0};
        std::barrier gate(4); History h{}; std::array<std::thread,3> workers;
        for(unsigned i=0;i<3;++i) workers[i]=std::thread([&,i]{
            gate.arrive_and_wait(); auto begin=clock.fetch_add(1);
            bool ok=apply(word,ops[k][i]); auto end=clock.fetch_add(1);
            h[i]={ops[k][i],begin,end,ok};
        });
        gate.arrive_and_wait(); for(auto& t:workers)t.join();
        require(linearizable(starts[k],h,word.load())); ++histories;
    }
    // Ordered controls: stale receipt after resend, and two invalid histories.
    std::atomic<U> word{pack({7,1,false})}; require(apply(word,c)); require(apply(word,s));
    require(!apply(word,c)); require(apply(word,{Deliver,8,true}));
    require(word.load()==pack({8,2,false}));
    History good{{{c,0,1,true},{s,2,3,true},{c,4,5,false}}};
    require(linearizable({7,1,false},good,pack({8,1,false})));
    auto bad=good; bad[2].ok=true;
    require(!linearizable({7,1,false},bad,pack({8,0,false})));
    History duplicate{{{c,0,5,true},{d,1,4,true},{x,2,3,true}}};
    require(!linearizable({7,1,false},duplicate,pack({7,2,true})));
    require(!linearizable({7,1,false},good,pack({8,2,false})));
    require(histories==1024);
    std::cout << "MAILBOX_SETTLEMENT_REFERENCE_PASS histories=" << histories << " operations=" << histories*3 << " mutants=3 controls=2\n";
}
