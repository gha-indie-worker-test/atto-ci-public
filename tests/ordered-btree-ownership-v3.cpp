// Trusted single-owner scalar tree plus move-only payload and epoch handle reference.
#define main fixed_v2_regression_main
#include "ordered-btree-fixed-v2.cpp"
#undef main
#include <utility>

struct Ledger {
    std::array<unsigned,8192> created{}, destroyed{};
    unsigned next=0;
    unsigned issue(){assert(next<created.size());created[next]=1;return next++;}
    void drop(unsigned id){assert(id<next&&created[id]==1&&destroyed[id]==0);++destroyed[id];}
    void check_all()const{for(unsigned i=0;i<next;++i)assert(created[i]==destroyed[i]);}
};
struct Payload {
    Ledger* ledger=nullptr;unsigned id=0;I value=0;
    Payload(Ledger& l,I v):ledger(&l),id(l.issue()),value(v){}
    Payload(const Payload&)=delete;Payload& operator=(const Payload&)=delete;
    Payload(Payload&& p)noexcept:ledger(std::exchange(p.ledger,nullptr)),id(p.id),value(p.value){}
    Payload& operator=(Payload&&)=delete;
    ~Payload(){if(ledger)ledger->drop(id);}
};

enum class Status{inserted,replaced,removed,absent,full,epoch_exhausted};
struct Outcome{Status status;std::optional<Payload> previous;};
struct OwnerIssuer {
    std::uint64_t next=1;bool exhausted=false;
    OwnerIssuer()=default;OwnerIssuer(const OwnerIssuer&)=delete;
    OwnerIssuer& operator=(const OwnerIssuer&)=delete;
    std::optional<std::uint64_t> issue(){
        if(exhausted)return {};
        const auto result=next;
        if(next==std::numeric_limits<std::uint64_t>::max())exhausted=true;else ++next;
        return result;
    }
};
template<unsigned T,unsigned N,std::uint64_t MaxEpoch=UINT64_MAX> class OwnedMap {
    static_assert(MaxEpoch>=1);
    Tree<T,N> index;
    std::array<std::optional<Payload>,N> slots{};
    const std::uint64_t owner;
    std::uint64_t epoch=1;
    unsigned free_slot()const{
        for(unsigned i=0;i<N;++i)if(!slots[i])return i;
        std::abort();
    }
public:
    // Caller must use one trusted issuer for the whole identity domain.
    class Handle{
        friend class OwnedMap;
        std::uint64_t owner,epoch;I key;
        Handle(std::uint64_t o,std::uint64_t e,I k):owner(o),epoch(e),key(k){}
    public:
        Handle(const Handle&)=default;
        Handle& operator=(const Handle&)=default;
    };
    explicit OwnedMap(OwnerIssuer& issuer):owner(issuer.issue().value()){}
    OwnedMap(const OwnedMap&)=delete;OwnedMap& operator=(const OwnedMap&)=delete;
    OwnedMap(OwnedMap&&)=delete;OwnedMap& operator=(OwnedMap&&)=delete;
    std::optional<Handle> borrow_token(I k)const{
        if(!index.get(k))return {};
        return Handle{owner,epoch,k};
    }
    std::optional<I> read(const Handle& h)const{
        if(h.owner!=owner||h.epoch!=epoch)return {};
        auto id=index.get(h.key);
        if(!id||*id<0||static_cast<std::uint64_t>(*id)>=N)return {};
        const auto& p=slots[static_cast<unsigned>(*id)];
        if(!p)return {};
        return p->value; // scalar copy only, never a raw reference
    }
    Outcome put(I k,Payload&& p){
        assert(p.ledger);
        auto old=index.get(k);
        if(!old&&index.size==N)return {Status::full,{}};
        if(epoch==MaxEpoch)return {Status::epoch_exhausted,{}};
        if(old){
            unsigned id=static_cast<unsigned>(*old);
            Outcome out{Status::replaced,std::optional<Payload>{std::move(*slots[id])}};
            slots[id].reset();slots[id].emplace(std::move(p));++epoch;return out;
        }
        unsigned id=free_slot();
        assert(index.put(k,id).kind==Kind::inserted);
        slots[id].emplace(std::move(p));++epoch;return {Status::inserted,{}};
    }
    Outcome remove(I k){
        auto old=index.get(k);
        if(!old)return {Status::absent,{}};
        if(epoch==MaxEpoch)return {Status::epoch_exhausted,{}};
        unsigned id=static_cast<unsigned>(*old);
        assert(index.remove(k).kind==Kind::removed);
        Outcome out{Status::removed,std::optional<Payload>{std::move(*slots[id])}};
        slots[id].reset();++epoch;return out;
    }
    bool validate()const{
        if(!index.validate())return false;
        std::array<bool,N> seen{};unsigned count=0;bool ok=true;
        auto f=[&](Entry e){if(e.v<0||static_cast<std::uint64_t>(e.v)>=N){ok=false;return;}
            unsigned i=static_cast<unsigned>(e.v);if(seen[i]||!slots[i]||!slots[i]->ledger){ok=false;return;}
            seen[i]=true;++count;};
        index.each(index.root,f);
        for(unsigned i=0;i<N;++i)if(seen[i]!=slots[i].has_value())return false;
        return ok&&count==index.size;
    }
};
static_assert(!std::is_copy_constructible_v<Payload>);
static_assert(!std::is_move_constructible_v<OwnedMap<2,4>>);
static unsigned stale=0,denials=0,ops=0,retired=0;
template<unsigned T,unsigned N> void ownership(){
    Ledger l;OwnerIssuer issuer;
    {
        OwnedMap<T,N> m(issuer);OwnedMap<T,N> other(issuer);
        std::array<std::optional<I>,32> oracle{};
        std::array<std::optional<unsigned>,32> ids{};
        std::array<std::optional<typename OwnedMap<T,N>::Handle>,32> saved{};
        unsigned size=0;std::uint32_t seed=0xc0123;
        for(unsigned j=0;j<3000;++j){
            Guard g;
            seed=seed*1664525u+1013904223u;
            unsigned k=(seed>>8)%32;bool put=(seed>>24)%2;
            for(unsigned x=0;x<32;++x)saved[x]=m.borrow_token(x);
            bool mutated=false;
            if(put){
                Payload p(l,j);unsigned id=p.id;
                auto result=m.put(k,std::move(p));
                if(!oracle[k]&&size==N){assert(result.status==Status::full&&p.ledger==&l);++denials;}
                else{
                    mutated=true;assert(!p.ledger);
                    if(oracle[k]){assert(result.status==Status::replaced&&result.previous&&result.previous->id==*ids[k]&&result.previous->value==*oracle[k]);++retired;}
                    else{assert(result.status==Status::inserted&&!result.previous);++size;}
                    oracle[k]=j;ids[k]=id;
                }
            }else{
                auto result=m.remove(k);
                if(!oracle[k])assert(result.status==Status::absent&&!result.previous);
                else{mutated=true;assert(result.status==Status::removed&&result.previous&&result.previous->id==*ids[k]);oracle[k].reset();ids[k].reset();--size;++retired;}
            }
            for(unsigned x=0;x<32;++x){
                if(saved[x]&&mutated){assert(!m.read(*saved[x]));++stale;}
                if(saved[x]&&!mutated)assert(m.read(*saved[x])==oracle[x]);
                auto h=m.borrow_token(x);assert(h.has_value()==oracle[x].has_value());
                if(h){assert(m.read(*h)==oracle[x]);assert(!other.read(*h));}
                if(ids[x])assert(l.destroyed[*ids[x]]==0);
            }
            assert(m.validate()&&other.validate());++ops;
        }
    }
    l.check_all();
}
int main(){
    auto alloc=new_calls;
    ownership<2,0>();ownership<2,1>();ownership<2,16>();ownership<6,16>();ownership<16,32>();
    Ledger l;OwnerIssuer issuer;
    OwnerIssuer exhausted;exhausted.next=UINT64_MAX;
    assert(exhausted.issue()==UINT64_MAX&&!exhausted.issue());
    {
        OwnedMap<2,2,3> m(issuer);
        Payload a(l,10);assert(m.put(1,std::move(a)).status==Status::inserted);
        auto old=m.borrow_token(1);assert(old);
        Payload b(l,20);assert(m.put(1,std::move(b)).status==Status::replaced);
        assert(!m.read(*old));++stale;
        auto fresh=m.borrow_token(1);
        Payload c(l,30);assert(m.put(2,std::move(c)).status==Status::epoch_exhausted&&c.ledger==&l);
        assert(m.remove(1).status==Status::epoch_exhausted&&m.read(*fresh)==20&&m.validate());
        auto other=issuer.issue();assert(other&&*other!=1);
        ++denials;
    }
    l.check_all();
    // A token survives the first map's teardown; a fresh identity rejects it.
    std::optional<OwnedMap<2,1>::Handle> old;
    {
        OwnedMap<2,1> m(issuer);Payload p(l,77);assert(m.put(0,std::move(p)).status==Status::inserted);old=m.borrow_token(0);
    }
    {
        OwnedMap<2,1> m(issuer);Payload p(l,77);assert(m.put(0,std::move(p)).status==Status::inserted);assert(!m.read(*old));++stale;
    }
    l.check_all();
    assert(new_calls==alloc);
    std::printf("BTREE_OWNERSHIP_PASS ops=%u stale_denials=%u capacity_or_epoch_denials=%u transferred_retirements=%u cpp_new_calls=0\n",ops,stale,denials,retired);
}
