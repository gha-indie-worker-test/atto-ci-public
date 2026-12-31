// Host C++ reference only: no compiled Atto guest or runtime parity claim.
#include <array>
#include <cstdint>
#include <iostream>
#include <limits>
#include <map>
#include <stdexcept>
using I=std::int64_t;
constexpr I MAX=std::numeric_limits<I>::max(), MIN=std::numeric_limits<I>::min();
constexpr I EDGE=INT64_C(9007199254740992);
class Snapshot {
    const std::map<I,I> pins;
public:
    explicit Snapshot(std::map<I,I> values):pins(std::move(values)){
        for(const auto& [id,e]:pins)if(id<1||e<1)throw std::invalid_argument("invalid identity");
    }
    bool accept(I id,I claim,I observed)const{
        const auto it=pins.find(id);
        return it!=pins.end()&&it->second==claim&&claim==observed;
    }
};
void require(bool b){if(!b)throw std::runtime_error("oracle mismatch");}
int main(){
    const std::array<I,6> ids={MIN,0,1,2,3,MAX};
    const std::array<I,5> choices={0,1,2,3,MAX};
    const std::array<I,7> epochs={MIN,-1,0,1,2,3,MAX};
    int accepted=0,rejected=0,checks=0;
    for(I a:choices)for(I b:choices)for(I c:choices){
        std::map<I,I> entries;
        if(a)entries.emplace(1,a);
        if(b)entries.emplace(2,b);
        if(c)entries.emplace(MAX,c);
        Snapshot snap(entries);entries.clear();
        for(I id:ids)for(I claim:epochs)for(I observed:epochs){
            I expected=id==1?a:id==2?b:id==MAX?c:0;
            bool ok=snap.accept(id,claim,observed);
            require(ok==(expected!=0&&claim==expected&&observed==expected));
            ++checks;if(ok)++accepted;else ++rejected;
        }
    }
    for(I e:std::array<I,4>{EDGE,EDGE+1,MAX-1,MAX}){
        Snapshot snap({{e,e}});
        require(snap.accept(e,e,e));
        require(!snap.accept(e-1,e,e));
        require(!snap.accept(e,e-1,e));
        require(!snap.accept(e,e,e-1));
        checks+=4;
    }
    for(const auto& [id,e]:std::array<std::pair<I,I>,4>{{{0,1},{1,0},{-1,1},{1,-1}}}){
        bool rejected_invalid=false;
        try{Snapshot snap({{id,e}});}catch(const std::invalid_argument&){rejected_invalid=true;}
        require(rejected_invalid);++checks;
    }
    require(accepted==300&&rejected==36450);
    std::cout<<"checks="<<checks<<" accepted="<<accepted<<" rejected="<<rejected<<"\n";
}
