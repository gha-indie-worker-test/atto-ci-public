// Reference only: read-only half-open range traversal, no escaping cursor.
#define main previous_native_main
#include "ordered-btree-fixed-v2.cpp"
#undef main
template<unsigned T,unsigned N> struct Range {
    using B=Tree<T,N>;using Id=typename B::Id;
    static constexpr unsigned height_bound(){
        // At least 2^(h+1)-1 entries for height h at minimum degree 2.
        unsigned x=N+1,d=0;while(x>1){x/=2;++d;}return d?d:1;
    }
    struct Frame{Id id;unsigned pos;};
    std::array<Frame,height_bound()> path{};
    unsigned depth=0,visits=0;
    const B& tree;
    explicit Range(const B& t):tree(t){}
    void push(Id id,unsigned pos){assert(depth<path.size());path[depth++]={id,pos};++visits;}
    void seek(I low){
        depth=0;visits=0;Id i=tree.root;
        for(;;){auto& a=tree.pool[i];unsigned p=tree.lower(a,low);push(i,p);
            if(a.leaf)break;
            if(p<a.n&&a.e[p].k==low)break;
            i=a.c[p];
        }
    }
    std::optional<Entry> next(){
        while(depth){
            auto& f=path[depth-1];auto& a=tree.pool[f.id];
            if(f.pos==a.n){--depth;continue;}
            Entry result=a.e[f.pos++];
            if(!a.leaf){
                Id i=a.c[f.pos];
                for(;;){push(i,0);auto& n=tree.pool[i];if(n.leaf)break;i=n.c[0];}
            }
            return result;
        }
        return {};
    }
    // Caller holds exclusive access or an immutable loan for this synchronous call.
    // Copy-only result: callback/reentrancy and escaping cursor intentionally absent.
    unsigned collect(I low,I high,std::array<Entry,N>& out){
        if(low>=high)return 0;
        seek(low);unsigned n=0;
        while(auto e=next()){if(e->k>=high)break;assert(e->k>=low&&n<N);out[n++]=*e;}
        return n;
    }
};
static unsigned queries=0,entries=0;
static constexpr std::array<I,9> keys={INT64_MIN,-4,-2,-1,0,1,2,4,INT64_MAX};
template<unsigned T,unsigned N> void verify_ranges(){
    for(unsigned mask=0;mask<(1u<<keys.size());++mask){
        Tree<T,N> t;
        std::array<bool,keys.size()> present{};
        for(unsigned j=0;j<keys.size();++j)if((mask>>j)&1u){auto r=t.put(keys[j],static_cast<I>(j));present[j]=r.kind==Kind::inserted;}
        assert(t.validate());
        for(I lo:keys)for(I hi:keys){
            Guard g;Range<T,N> r(t);std::array<Entry,N> out{},expected{};unsigned count=0;
            for(unsigned j=0;j<keys.size();++j)if(present[j]&&lo<hi&&keys[j]>=lo&&keys[j]<hi)expected[count++]={keys[j],static_cast<I>(j)};
            auto n=r.collect(lo,hi,out);assert(n==count);
            for(unsigned j=0;j<n;++j)assert(out[j]==expected[j]);
            ++queries;entries+=n;
        }
        // Exercise contraction / recycled paths, independently check all ordered bounds.
        for(unsigned j=0;j<keys.size();j+=2){t.remove(keys[j]);present[j]=false;}
        assert(t.validate());
        for(I lo:keys)for(I hi:keys){
            Guard g;Range<T,N> r(t);std::array<Entry,N> out{},expected{};unsigned count=0;
            for(unsigned j=0;j<keys.size();++j)if(present[j]&&lo<hi&&keys[j]>=lo&&keys[j]<hi)expected[count++]={keys[j],static_cast<I>(j)};
            auto n=r.collect(lo,hi,out);assert(n==count);
            for(unsigned j=0;j<n;++j)assert(out[j]==expected[j]);
            ++queries;entries+=n;
        }
    }
}
int main(){
    auto alloc=new_calls;
    verify_ranges<2,0>();verify_ranges<2,1>();verify_ranges<2,9>();verify_ranges<3,9>();verify_ranges<6,9>();
    assert(new_calls==alloc);
    std::printf("BTREE_RANGE_PASS queries=%u entries=%u cpp_new_calls=0\n",queries,entries);
}
