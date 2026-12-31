#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <new>
#include <thread>
#include <utility>

// Trusted host accounting reference; Tree outlives all leases and operations.
static void check(bool b){if(!b)std::abort();}
using U=std::uint64_t;
static std::atomic<U> next_id{1};
static U identity(){auto n=next_id.load();while(n!=std::numeric_limits<U>::max()){if(next_id.compare_exchange_weak(n,n+1))return n;}return 0;}
class Tree final{
    static constexpr unsigned N=4,M=2;
    const U id_=identity();
    const std::array<unsigned,N> parent_{N,0,1,0};
    const std::array<U,N> cap_{4,3,3,3};
    struct Entry{U epoch=0,bytes=0;unsigned node=0,ready=0,active=0;bool reserved=false;};
    std::array<Entry,M> entries_{};std::array<U,N> used_{};std::array<bool,N> sealed_{};std::mutex mu_;
public:
    class Ticket{friend class Tree;U owner_=0,epoch_=0;unsigned slot_=M;};
    class Lease{friend class Tree;Tree* owner_=nullptr;Ticket t_{};unsigned r_=0;
    public:Lease()=default;Lease(const Lease&)=delete;Lease& operator=(const Lease&)=delete;
        Lease(Lease&& o)noexcept:owner_(std::exchange(o.owner_,nullptr)),t_(o.t_),r_(o.r_){}
        Lease& operator=(Lease&&)=delete;~Lease(){reset();}
        void reset()noexcept{if(owner_)check(owner_->finish(*this));}
        bool active()const noexcept{return owner_!=nullptr;}
    };
    ~Tree(){seal(0);for(const auto& e:entries_)check(!e.active);}
    bool reserve(unsigned node,U bytes,Ticket& out){std::lock_guard<std::mutex> l(mu_);out={};
        if(!id_||node>=N||!bytes)return false;
        unsigned i=0;while(i<M&&(entries_[i].bytes||entries_[i].epoch==std::numeric_limits<U>::max()))++i;
        if(i==M)return false;
        for(unsigned v=node;v<N;v=parent_[v])if(sealed_[v]||bytes>cap_[v]-used_[v])return false;
        for(unsigned v=node;v<N;v=parent_[v])used_[v]+=bytes;
        auto& e=entries_[i];++e.epoch;e.bytes=bytes;e.node=node;e.reserved=true;out.owner_=id_;out.epoch_=e.epoch;out.slot_=i;return true;}
    bool publish(Ticket t,unsigned mask){std::lock_guard<std::mutex> l(mu_);auto* e=lookup(t);
        if(!e||!e->reserved||!mask||mask>3||sealed_[e->node])return false;
        e->reserved=false;e->ready=mask;return true;}
    bool claim(Ticket t,unsigned r,Lease& out){std::lock_guard<std::mutex> l(mu_);auto* e=lookup(t);
        if(!e||out.active()||r>=2||sealed_[e->node]||!(e->ready&(1u<<r)))return false;
        e->ready&=~(1u<<r);e->active|=1u<<r;out.owner_=this;out.t_=t;out.r_=r;return true;}
    bool finish(Lease& a)noexcept{std::lock_guard<std::mutex> l(mu_);auto* e=lookup(a.t_);
        if(a.owner_!=this||!e||!(e->active&(1u<<a.r_)))return false;
        e->active&=~(1u<<a.r_);a.owner_=nullptr;retire(*e);return true;}
    void seal(unsigned node){std::lock_guard<std::mutex> l(mu_);if(node>=N)return;
        for(unsigned i=0;i<N;++i)for(unsigned v=i;v<N;v=parent_[v])if(v==node)sealed_[i]=true;
        for(auto& e:entries_)if(e.bytes&&sealed_[e.node]){e.reserved=false;e.ready=0;retire(e);}}
    std::array<U,N> snapshot(){std::lock_guard<std::mutex> l(mu_);return used_;}
private:
    Entry* lookup(Ticket t){if(!id_||t.owner_!=id_||t.slot_>=M||!t.epoch_)return nullptr;auto& e=entries_[t.slot_];return e.bytes&&e.epoch==t.epoch_?&e:nullptr;}
    void retire(Entry& e){if(e.reserved||e.ready||e.active)return;for(unsigned v=e.node;v<N;v=parent_[v]){check(used_[v]>=e.bytes);used_[v]-=e.bytes;}e.bytes=0;}
};
int main(){
    constexpr unsigned rounds=256;const std::array<U,4> zero{};
    for(unsigned i=0;i<rounds;++i){
        Tree t,foreign;Tree::Ticket a,b,f;Tree::Lease x,y;
        check(t.reserve(2,2,a)&&foreign.reserve(2,2,f)&&foreign.publish(f,3)&&t.publish(a,3));
        check(!t.claim(f,0,x)&&t.claim(a,0,x)&&!t.claim(a,0,y)&&!foreign.finish(x));
        {Tree::Lease moved(std::move(x));check(!x.active()&&moved.active());}
        check((t.snapshot()==std::array<U,4>{2,2,2,0}));
        try{check(t.claim(a,1,y));Tree::Lease unwind(std::move(y));throw 1;}catch(int){}
        check(t.snapshot()==zero&&!t.finish(y)&&t.reserve(2,1,b)&&!t.claim(a,0,x));
        t.seal(0);check(t.snapshot()==zero);
        alignas(Tree) std::byte space[sizeof(Tree)];Tree::Ticket old,fresh;
        auto* first=new(space) Tree;check(first->reserve(2,1,old));first->~Tree();
        auto* second=new(space) Tree;check(second->reserve(2,1,fresh)&&second->publish(fresh,1));
        check(!second->claim(old,0,x)&&second->claim(fresh,0,x));x.reset();second->~Tree();
    }
    for(unsigned i=0;i<rounds;++i){
        Tree t;Tree::Ticket a,b;Tree::Lease x,y,z;
        check(t.reserve(2,2,a)&&t.publish(a,3)&&t.claim(a,0,x)&&t.claim(a,1,y));
        check(t.reserve(3,2,b)&&t.publish(b,1)&&t.claim(b,0,z));
        std::atomic<bool> go{false};auto run=[&](Tree::Lease& v){while(!go.load(std::memory_order_acquire))std::this_thread::yield();v.reset();v.reset();};
        std::thread p([&]{run(x);}),q([&]{run(y);});go.store(true,std::memory_order_release);t.seal(1);p.join();q.join();
        check((t.snapshot()==std::array<U,4>{2,0,0,2}));t.seal(0);z.reset();check(t.snapshot()==zero);
    }
    std::cout<<"TREE_LEASE_PASS identity_unwind="<<rounds<<" concurrent="<<rounds<<'\n';
}
