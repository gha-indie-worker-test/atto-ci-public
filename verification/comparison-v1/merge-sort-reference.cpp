#include <array>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <random>
#include <utility>

void require(bool ok) { if (!ok) std::abort(); }
struct Item {
    int key=0, id=-1;
    Item()=default;
    Item(const Item&)=delete;
    Item& operator=(const Item&)=delete;
    Item(Item&& x) noexcept : key(x.key), id(std::exchange(x.id,-1)) { require(id>=0); }
    Item& operator=(Item&& x) noexcept {
        require(id==-1 && x.id>=0);
        key=x.key; id=std::exchange(x.id,-1); return *this;
    }
};
struct Result { bool ok; std::uint64_t comparisons, moves; };
// Model precondition: disjoint exclusive buffers, live input, empty scratch.
// Fixed-capacity caller-provided scratch; no allocation inside the algorithm.
Result stable_merge(Item* a, Item* scratch, unsigned n, unsigned cap, bool desc) {
    if (n<2) return {true,0,0};
    if (cap<n) return {false,0,0};
    Result r{true,0,0};
    for (unsigned w=1;w<n;) {
        unsigned lo=0;
        while (lo<n) {
            unsigned mid=lo+((n-lo<w)?n-lo:w);
            unsigned hi=mid+((n-mid<w)?n-mid:w);
            unsigned l=lo, h=mid, out=lo;
            while(l<mid && h<hi) {
                ++r.comparisons;
                bool right=desc?a[h].key>a[l].key:a[h].key<a[l].key;
                scratch[out++]=std::move(a[right?h++:l++]); ++r.moves;
            }
            while(l<mid){scratch[out++]=std::move(a[l++]);++r.moves;}
            while(h<hi){scratch[out++]=std::move(a[h++]);++r.moves;}
            require(out==hi);
            lo=hi;
        }
        for(unsigned i=0;i<n;++i){a[i]=std::move(scratch[i]);++r.moves;}
        if(w>=n-w) break;
        w+=w;
    }
    return r;
}
int main(){
    std::uint64_t cases=0, comparisons=0, moves=0, rejects=0;
    std::mt19937 rng(0x4154544f);
    auto check=[&](unsigned n,const std::array<int,256>& keys,bool desc){
        std::array<Item,256> a{}, s{};
        for(unsigned i=0;i<n;++i){a[i].key=keys[i];a[i].id=int(i);}
        if(n>=2){auto r=stable_merge(a.data(),s.data(),n,n-1,desc);require(!r.ok && !r.moves && !r.comparisons);for(unsigned i=0;i<n;++i)require(a[i].id==int(i)&&a[i].key==keys[i]);++rejects;}
        auto r=stable_merge(a.data(),s.data(),n,n,desc);require(r.ok);
        unsigned pos=0;
        for(int rank=0;rank<17;++rank){int k=desc?8-rank:rank-8;for(unsigned i=0;i<n;++i)if(keys[i]==k){require(a[pos].id==int(i)&&a[pos].key==k);++pos;}}
        require(pos==n);
        for(unsigned i=0;i<256;++i){require(s[i].id==-1);if(i>=n)require(a[i].id==-1);}
        unsigned passes=0;for(unsigned x=n;x>1;x=(x+1)/2)++passes;
        require(r.comparisons<=std::uint64_t(n)*passes && r.moves==2ULL*n*passes);
        ++cases;comparisons+=r.comparisons;moves+=r.moves;
    };
    unsigned p=1;
    for(unsigned n=0;n<=9;++n,p*=3)for(unsigned c=0;c<p;++c){std::array<int,256> keys{};unsigned x=c;for(unsigned i=0;i<n;++i){keys[i]=int(x%3)-1;x/=3;}check(n,keys,false);check(n,keys,true);}
    for(unsigned t=0;t<4096;++t){unsigned n=rng()%257;std::array<int,256> keys{};for(unsigned i=0;i<n;++i)keys[i]=int(rng()%17)-8;check(n,keys,false);check(n,keys,true);}
    std::cout<<"cases="<<cases<<" comparisons="<<comparisons<<" moves="<<moves<<" scratch_rejects="<<rejects<<'\n';
}
