// Bounded signed-i64 B-tree reference. No guest compiler or generic drop claim.
#ifdef NDEBUG
#error Reference tests require enabled assertions
#endif
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdlib>
#include <cstdio>
#include <limits>
#include <new>
#include <optional>
#include <type_traits>
static bool forbid_new=false;
static std::uint64_t new_calls=0;
void* operator new(std::size_t n) {
    if(forbid_new) std::abort();
    ++new_calls;
    if(void* p=std::malloc(n?n:1)) return p;
    throw std::bad_alloc();
}
void* operator new[](std::size_t n){return ::operator new(n);}
void operator delete(void* p) noexcept {std::free(p);}
void operator delete[](void* p) noexcept {std::free(p);}
void operator delete(void* p,std::size_t) noexcept {std::free(p);}
void operator delete[](void* p,std::size_t) noexcept {std::free(p);}
struct Guard{Guard(){assert(!forbid_new);forbid_new=true;}~Guard(){forbid_new=false;}};
using I=std::int64_t;
struct Entry{I k=0,v=0; bool operator==(const Entry&)const=default;};
enum class Kind{inserted,replaced,removed,absent,full};
struct Result{Kind kind;I old=0;bool operator==(const Result&)const=default;};
template<unsigned T,unsigned N> struct Tree {
    static_assert(T>=2&&T<=32&&N<=65535);
    static constexpr unsigned M=2*T-1,P=N==0?1:1+(N-1)/(T-1);
    using Id=std::uint16_t;
    static constexpr Id nil=std::numeric_limits<Id>::max();
    struct Node {
        std::array<Entry,M> e{};
        std::array<Id,M+1> c{};
        unsigned n=0;
        bool leaf=true,live=false;
        bool operator==(const Node&)const=default;
    };
    std::array<Node,P> pool{};
    std::array<Id,P> free{};
    unsigned avail=P,size=0;
    Id root=nil;
    Tree(){for(unsigned i=0;i<P;++i)free[i]=static_cast<Id>(P-1-i);root=alloc(true);}
    Tree(const Tree&)=default; // test snapshots only; no public handle contract
    bool operator==(const Tree&)const=default;
    Id alloc(bool leaf){
        assert(avail>0);Id i=free[--avail];assert(i<P&&!pool[i].live);
        pool[i]=Node{};pool[i].c.fill(nil);pool[i].leaf=leaf;pool[i].live=true;return i;
    }
    void release(Id i){
        assert(i<P&&pool[i].live&&avail<P);
        pool[i]=Node{};free[avail++]=i;
    }
    unsigned lower(const Node& a,I k)const{
        unsigned j=0;while(j<a.n&&a.e[j].k<k)++j;return j;
    }
    struct Pos{Id id;unsigned j;};
    std::optional<Pos> find(I k)const {
        Id i=root;for(;;){const auto& a=pool[i];unsigned j=lower(a,k);
            if(j<a.n&&a.e[j].k==k)return Pos{i,j};
            if(a.leaf)return {};
            i=a.c[j];}
    }
    std::optional<I> get(I k)const{auto p=find(k);if(p)return pool[p->id].e[p->j].v;return {};}
    void split(Id parent,unsigned j){
        auto& p=pool[parent];assert(p.n<M&&j<=p.n);
        Id left=p.c[j];auto& a=pool[left];assert(a.n==M);
        Id right=alloc(a.leaf);auto& b=pool[right];b.n=T-1;
        Entry mid=a.e[T-1];
        for(unsigned q=0;q<T-1;++q)b.e[q]=a.e[T+q];
        if(!a.leaf)for(unsigned q=0;q<T;++q){b.c[q]=a.c[T+q];a.c[T+q]=nil;}
        for(unsigned q=T-1;q<M;++q)a.e[q]={};
        a.n=T-1;
        for(unsigned q=p.n;q>j;--q){p.e[q]=p.e[q-1];p.c[q+1]=p.c[q];}
        p.e[j]=mid;p.c[j+1]=right;++p.n;
    }
    Result put(I k,I v){
        if(auto p=find(k)){auto& e=pool[p->id].e[p->j];I old=e.v;e.v=v;return {Kind::replaced,old};}
        if(size==N)return {Kind::full};
        if(pool[root].n==M){Id r=alloc(false);pool[r].c[0]=root;root=r;split(r,0);}
        Id i=root;while(!pool[i].leaf){
            unsigned j=lower(pool[i],k);
            if(pool[pool[i].c[j]].n==M){split(i,j);if(k>pool[i].e[j].k)++j;}
            i=pool[i].c[j];
        }
        auto& a=pool[i];assert(a.n<M);unsigned j=lower(a,k);
        for(unsigned q=a.n;q>j;--q)a.e[q]=a.e[q-1];
        a.e[j]={k,v};++a.n;++size;return {Kind::inserted};
    }
    Id merge(Id i,unsigned j){
        auto& p=pool[i];Id x=p.c[j],y=p.c[j+1];auto& a=pool[x];auto& b=pool[y];
        assert(a.n+b.n+1<=M&&a.leaf==b.leaf);
        unsigned old=a.n;a.e[old]=p.e[j];
        for(unsigned q=0;q<b.n;++q)a.e[old+1+q]=b.e[q];
        if(!a.leaf)for(unsigned q=0;q<=b.n;++q)a.c[old+1+q]=b.c[q];
        a.n+=b.n+1;
        for(unsigned q=j;q+1<p.n;++q){p.e[q]=p.e[q+1];p.c[q+1]=p.c[q+2];}
        p.e[p.n-1]={};p.c[p.n]=nil;--p.n;release(y);return x;
    }
    void borrow_left(Id i,unsigned j){
        auto& p=pool[i];auto& a=pool[p.c[j]];auto& b=pool[p.c[j-1]];
        assert(a.n<M&&b.n>=T);
        for(unsigned q=a.n;q>0;--q)a.e[q]=a.e[q-1];
        if(!a.leaf){for(unsigned q=a.n+1;q>0;--q)a.c[q]=a.c[q-1];a.c[0]=b.c[b.n];b.c[b.n]=nil;}
        a.e[0]=p.e[j-1];p.e[j-1]=b.e[b.n-1];b.e[b.n-1]={};--b.n;++a.n;
    }
    void borrow_right(Id i,unsigned j){
        auto& p=pool[i];auto& a=pool[p.c[j]];auto& b=pool[p.c[j+1]];
        assert(a.n<M&&b.n>=T);
        a.e[a.n]=p.e[j];p.e[j]=b.e[0];
        if(!a.leaf){a.c[a.n+1]=b.c[0];for(unsigned q=0;q<b.n;++q)b.c[q]=b.c[q+1];b.c[b.n]=nil;}
        for(unsigned q=0;q+1<b.n;++q)b.e[q]=b.e[q+1];
        b.e[b.n-1]={};--b.n;++a.n;
    }
    Entry extreme(Id i,bool last)const{
        while(!pool[i].leaf)i=pool[i].c[last?pool[i].n:0];
        const auto& a=pool[i];return a.e[last?a.n-1:0];
    }
    void erase(Id i,I k){
        auto& a=pool[i];unsigned j=lower(a,k);
        if(j<a.n&&a.e[j].k==k){
            if(a.leaf){for(unsigned q=j;q+1<a.n;++q)a.e[q]=a.e[q+1];a.e[--a.n]={};return;}
            Id l=a.c[j],r=a.c[j+1];
            if(pool[l].n>=T){Entry e=extreme(l,true);a.e[j]=e;erase(l,e.k);}
            else if(pool[r].n>=T){Entry e=extreme(r,false);a.e[j]=e;erase(r,e.k);}
            else erase(merge(i,j),k);
            return;
        }
        assert(!a.leaf);Id c=a.c[j];
        if(pool[c].n==T-1){
            if(j&&pool[a.c[j-1]].n>=T)borrow_left(i,j);
            else if(j<a.n&&pool[a.c[j+1]].n>=T)borrow_right(i,j);
            else if(j<a.n)c=merge(i,j);
            else c=merge(i,j-1);
        }
        erase(c,k);
    }
    Result remove(I k){
        auto p=find(k);if(!p)return {Kind::absent};
        I old=pool[p->id].e[p->j].v;erase(root,k);--size;
        if(!pool[root].leaf&&!pool[root].n){Id old_root=root;root=pool[root].c[0];release(old_root);}
        return {Kind::removed,old};
    }
    bool validate()const{
        if(avail>P||size>N||root>=P)return false;
        std::array<bool,P> seen{},freed{};
        unsigned count=0,live=0;std::optional<unsigned> leaf_depth;
        auto visit=[&](auto&& self,Id i,std::optional<I> lo,std::optional<I> hi,unsigned d,bool isroot)->bool{
            if(i>=P||seen[i]||!pool[i].live||d>=P)return false;
            seen[i]=true;++live;const auto& a=pool[i];
            if(a.n>M||a.n<(isroot?(a.leaf?0u:1u):T-1))return false;
            if(count>N||a.n>N-count)return false;
            count+=a.n;
            for(unsigned j=0;j<a.n;++j){
                I k=a.e[j].k;if((lo&&k<=*lo)||(hi&&k>=*hi)||(j&&k<=a.e[j-1].k))return false;
            }
            if(a.leaf){
                for(Id c:a.c)if(c!=nil)return false;
                if(leaf_depth&&*leaf_depth!=d)return false;
                leaf_depth=d;return true;
            }
            for(unsigned j=a.n+1;j<=M;++j)if(a.c[j]!=nil)return false;
            for(unsigned j=0;j<=a.n;++j)if(!self(self,a.c[j],j?std::optional<I>{a.e[j-1].k}:lo,j<a.n?std::optional<I>{a.e[j].k}:hi,d+1,false))return false;
            return true;
        };
        if(!visit(visit,root,{},{},0,true)||count!=size||live+avail!=P)return false;
        for(unsigned j=0;j<avail;++j){Id i=free[j];if(i>=P||freed[i]||pool[i].live||seen[i])return false;freed[i]=true;}
        for(unsigned j=0;j<P;++j)if(seen[j]!=pool[j].live||seen[j]==freed[j])return false;
        return true;
    }
    template<class F> void each(Id i,F& f)const{
        const auto& a=pool[i];
        for(unsigned j=0;j<a.n;++j){if(!a.leaf)each(a.c[j],f);f(a.e[j]);}
        if(!a.leaf)each(a.c[a.n],f);
    }
};
static std::uint64_t transitions=0,full=0,controls=0;
static constexpr unsigned K=96;
static I key(unsigned k){return k==0?std::numeric_limits<I>::min():k==K-1?std::numeric_limits<I>::max():static_cast<I>(k)-48;}
struct Oracle{std::array<std::optional<I>,K> v{};unsigned size=0;};
template<unsigned T,unsigned N> void step(Tree<T,N>& t,Oracle& o,bool put,unsigned k,I v){
    Guard guard;auto before=t;auto prev=o.v[k];Result exp{Kind::absent};
    if(put){if(prev){exp={Kind::replaced,*prev};o.v[k]=v;}else if(o.size==N){exp={Kind::full};++full;}else{exp={Kind::inserted};o.v[k]=v;++o.size;}}
    else if(prev){exp={Kind::removed,*prev};o.v[k].reset();--o.size;}
    Result got=put?t.put(key(k),v):t.remove(key(k));assert(got==exp);
    if(exp.kind==Kind::full||exp.kind==Kind::absent)assert(t==before);
    assert(t.validate()&&t.size==o.size);
    unsigned ix=0,visited=0;
    auto f=[&](Entry e){while(ix<K&&!o.v[ix])++ix;assert(ix<K&&e.k==key(ix)&&e.v==*o.v[ix]);++ix;++visited;};
    t.each(t.root,f);assert(visited==o.size);
    for(unsigned j=0;j<K;++j)assert(t.get(key(j))==o.v[j]);
    ++transitions;
}
template<unsigned N> void exhaust(){
    for(unsigned code=0;code<7776;++code){
        Tree<2,N> t;Oracle o;unsigned c=code;
        for(unsigned j=0;j<5;++j){unsigned x=c%6;c/=6;step(t,o,x<3,x%3,static_cast<I>(j)-2);}
    }
}
static std::uint32_t rng=0xa71b9e5u;
static std::uint32_t next(){rng=rng*1664525u+1013904223u;return rng;}
template<unsigned T,unsigned N> void mixed(){
    Tree<T,N> t;Oracle o;
    for(unsigned j=0;j<K;++j)step(t,o,true,j,j);
    for(unsigned j=K;j>0;--j)step(t,o,false,j-1,0);
    for(unsigned j=0;j<20000;++j){unsigned k=(next()>>8)%K;bool put=(next()>>24)%2;I v=static_cast<I>(next());step(t,o,put,k,v);}
    for(unsigned j=0;j<K;++j)step(t,o,false,j,0);
    assert(t.size==0&&t.avail==t.P-1&&t.pool[t.root].leaf&&t.pool[t.root].n==0);
}
template<class F> void mutant(F f){
    Tree<2,32> t;for(unsigned j=0;j<20;++j)t.put(j,j);
    assert(t.validate());f(t);assert(!t.validate());++controls;
}
int main(){
    auto allocations=new_calls;
    exhaust<0>();exhaust<1>();exhaust<2>();exhaust<3>();
    mixed<2,64>();mixed<3,64>();mixed<6,64>();mixed<16,64>();mixed<2,96>();mixed<32,64>();mixed<6,0>();mixed<16,1>();
    mutant([](auto& t){++t.size;});
    mutant([](auto& t){t.pool[t.root].c[0]=t.root;});
    mutant([](auto& t){t.pool[t.root].c[0]=t.nil;});
    mutant([](auto& t){t.pool[t.root].c[1]=t.pool[t.root].c[0];});
    mutant([](auto& t){t.free[1]=t.free[0];});
    mutant([](auto& t){t.pool[t.free[0]].live=true;});
    mutant([](auto& t){t.pool[t.root].n=t.M+1;});
    mutant([](auto& t){t.pool[t.root].e[0].k=std::numeric_limits<I>::max();});
    assert(new_calls==allocations);
    std::printf("BTREE_NATIVE_PASS transitions=%llu capacity_denials=%llu mutants=%llu cpp_new_calls=%llu\n",(unsigned long long)transitions,(unsigned long long)full,(unsigned long long)controls,(unsigned long long)(new_calls-allocations));
    return 0;
}
