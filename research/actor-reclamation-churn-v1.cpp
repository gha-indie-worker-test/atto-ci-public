// Native allocation/reclamation smoke test; no timing or guest-runtime claim.
#include <array>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <memory>
#include <memory_resource>
#include <vector>

constexpr std::size_t slots = 192, nil = slots;
struct Node { std::array<std::size_t,2> edges{nil,nil}; std::uint64_t value{}; };
using Set = std::array<bool,slots>;
struct Heap {
    std::array<std::unique_ptr<Node>,slots> cells{};
    std::array<unsigned,slots> refs{};
    Set roots{};
    std::size_t allocated=0, released=0, peak=0;
    bool rc;
    explicit Heap(bool reference_counted):rc(reference_counted){}
    std::size_t count() const {return allocated-released;}
    std::size_t make(std::uint64_t value) {
        for(std::size_t i=0;i<slots;++i) if(!cells[i]) {
            assert(!roots[i] && refs[i]==0);
            cells[i]=std::make_unique<Node>(); cells[i]->value=value;
            roots[i]=true; refs[i]=rc?1:0; ++allocated;
            if(count()>peak)peak=count();
            return i;
        }
        assert(false && "slot exhaustion"); return nil;
    }
    void release(std::size_t i) {
        assert(cells[i] && !roots[i]); cells[i].reset(); ++released; refs[i]=0;
    }
    void decrement(std::size_t i) {
        assert(i<slots && cells[i] && refs[i]);
        std::vector<std::size_t> work;
        if(--refs[i]==0)work.push_back(i);
        while(!work.empty()) {
            auto k=work.back();work.pop_back();
            auto edges=cells[k]->edges; release(k);
            for(auto j:edges)if(j!=nil){assert(cells[j] && refs[j]);if(--refs[j]==0)work.push_back(j);}
        }
    }
    void link(std::size_t i,std::size_t field,std::size_t j) {
        assert(i<slots && cells[i] && field<2 && (j==nil || (j<slots && cells[j])));
        auto old=cells[i]->edges[field];
        if(rc && j!=nil)++refs[j];
        cells[i]->edges[field]=j;
        if(rc && old!=nil)decrement(old);
    }
    void drop(std::size_t i) {
        assert(cells[i] && roots[i]);roots[i]=false;if(rc)decrement(i);
    }
    Set oracle() const {
        auto live=roots;
        for(;;){
            auto next=live;
            for(std::size_t i=0;i<slots;++i)if(live[i]){
                assert(cells[i]);for(auto j:cells[i]->edges)if(j!=nil){assert(cells[j]);next[j]=true;}
            }
            if(next==live)return live;
            live=next;
        }
    }
    void collect() {
        assert(!rc); auto expected=oracle();
        std::array<std::uint64_t,(slots+63)/64> marks{};
        std::vector<std::size_t> work;
        auto shade=[&](std::size_t i){assert(cells[i]);auto bit=std::uint64_t{1}<<(i%64);if(!(marks[i/64]&bit)){marks[i/64]|=bit;work.push_back(i);}};
        for(std::size_t i=0;i<slots;++i)if(roots[i])shade(i);
        while(!work.empty()){auto i=work.back();work.pop_back();for(auto j:cells[i]->edges)if(j!=nil)shade(j);}
        for(std::size_t i=0;i<slots;++i){bool marked=(marks[i/64]>>(i%64))&1;assert(marked==expected[i]);if(cells[i]&&!marked)release(i);}
    }
    void validate() const {
        auto live=oracle(); std::array<unsigned,slots> expected{};
        std::size_t occupied=0;
        for(std::size_t i=0;i<slots;++i){if(!cells[i]){assert(!live[i]);continue;}++occupied;
            if(roots[i])++expected[i];
            for(auto j:cells[i]->edges)if(j!=nil){assert(cells[j]);++expected[j];}
        }
        if(rc)assert(expected==refs);
        assert(occupied==count());
    }
};

static void churn(bool rc) {
    Heap h(rc); auto persistent=h.make(123);
    for(unsigned turn=0;turn<1000;++turn){
        auto head=h.make(turn), tail=head;
        for(unsigned i=1;i<65;++i){auto n=h.make(turn+i);h.link(tail,0,n);h.drop(n);tail=n;}
        assert(h.cells[tail]->value==turn+64);
        h.drop(head);if(!rc)h.collect();h.validate();
        assert(h.count()==1 && h.cells[persistent]->value==123);
    }
    h.drop(persistent);if(!rc)h.collect();h.validate();assert(h.count()==0);
    std::cout<<(rc?"rc":"bitmap")<<",churn,"<<h.allocated<<','<<h.released<<','<<h.peak<<'\n';
}
static void cycles(bool rc){
    Heap h(rc);auto p=h.make(99),a=h.make(1),b=h.make(2);
    h.link(a,0,b);h.link(b,0,a);h.drop(a);h.drop(b);
    if(!rc)h.collect();
    h.validate();assert(h.count()==(rc?3u:1u));
    // Privileged test teardown breaks the RC cycle; not a guest API.
    if(rc){h.link(a,0,nil);h.validate();assert(h.count()==1);}
    h.drop(p);if(!rc)h.collect();h.validate();assert(h.count()==0);
    std::cout<<(rc?"rc":"bitmap")<<",cycle,"<<h.allocated<<','<<h.released<<','<<h.peak<<'\n';
}
struct CountResource:std::pmr::memory_resource {
    std::size_t outstanding=0,peak=0;
    void* do_allocate(std::size_t n,std::size_t a) override {
        auto p=std::pmr::new_delete_resource()->allocate(n,a);outstanding+=n;if(outstanding>peak)peak=outstanding;return p;
    }
    void do_deallocate(void* p,std::size_t n,std::size_t a) override {
        assert(outstanding>=n);outstanding-=n;std::pmr::new_delete_resource()->deallocate(p,n,a);
    }
    bool do_is_equal(const std::pmr::memory_resource& other) const noexcept override{return this==&other;}
};
static void regions(){
    CountResource backing;auto persistent=std::make_unique<Node>();persistent->value=123;
    std::size_t made=0, destroyed=0, peak=0;
    for(unsigned turn=0;turn<1000;++turn){
        std::pmr::monotonic_buffer_resource scratch(&backing);
        std::pmr::polymorphic_allocator<Node> alloc(&scratch);
        std::array<Node*,65> nodes{};
        for(unsigned i=0;i<nodes.size();++i){nodes[i]=alloc.allocate(1);std::construct_at(nodes[i]);nodes[i]->value=turn+i;++made;if(made-destroyed>peak)peak=made-destroyed;if(i)nodes[i-1]->edges[0]=i;}
        assert(nodes.back()->value==turn+64 && persistent->value==123);
        for(auto p:nodes){std::destroy_at(p);++destroyed;}
        scratch.release();assert(backing.outstanding==0);
    }
    assert(made==65000 && destroyed==made && peak==65);
    std::cout<<"region,churn,"<<made<<','<<destroyed<<','<<peak<<'\n';
    std::cout<<"region_upstream_peak_bytes,"<<backing.peak<<'\n';
}
int main(){churn(false);churn(true);cycles(false);cycles(true);regions();}
