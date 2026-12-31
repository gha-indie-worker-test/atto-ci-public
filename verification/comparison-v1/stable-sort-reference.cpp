#include <array>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <utility>
struct Item {
    int key=-1, id=-1;
    Item()=default;
    Item(const Item&)=delete;
    Item& operator=(const Item&)=delete;
    Item(Item&& x) noexcept : key(x.key), id(std::exchange(x.id,-1)) {}
    Item& operator=(Item&& x) noexcept {
        if(id!=-1 || x.id==-1) std::abort();
        key=x.key; id=std::exchange(x.id,-1); return *this;
    }
};
struct Count { unsigned comparisons=0, swaps=0; };
bool before(int a,int b,bool descending){return descending?a>b:a<b;}
Count stable_sort(Item* a,unsigned n,bool descending){
    Count c;
    for(unsigned i=1;i<n;++i){
        unsigned j=i;
        while(j>0){
            ++c.comparisons;
            if(!before(a[j].key,a[j-1].key,descending)) break;
            std::swap(a[j],a[j-1]); ++c.swaps; --j;
        }
    }
    return c;
}
void require(bool b){if(!b) std::abort();}
int main(){
    std::uint64_t cases=0, comparisons=0, swaps=0;
    unsigned possibilities=1;
    for(unsigned n=0;n<=9;++n,possibilities*=3){
        for(unsigned code=0;code<possibilities;++code){
            for(bool descending:{false,true}){
                std::array<Item,9> a{};
                std::array<int,9> keys{};
                unsigned x=code;
                for(unsigned i=0;i<n;++i){keys[i]=int(x%3);x/=3;a[i].key=keys[i];a[i].id=int(i);}
                auto c=stable_sort(a.data(),n,descending);
                unsigned pos=0;
                for(int k=0;k<3;++k){int target=descending?2-k:k;
                    for(unsigned i=0;i<n;++i) if(keys[i]==target){require(a[pos].key==target && a[pos].id==int(i));++pos;}
                }
                require(pos==n);
                for(unsigned i=n;i<a.size();++i)require(a[i].id==-1);
                unsigned bound=n==0?0:n*(n-1)/2;
                require(c.swaps<=c.comparisons && c.comparisons<=bound);
                ++cases;comparisons+=c.comparisons;swaps+=c.swaps;
            }
        }
    }
    std::cout<<"cases="<<cases<<" comparisons="<<comparisons<<" swaps="<<swaps<<'\n';
}
