#include <array>
#include <cstdlib>
#include <iostream>
#include <set>
#include <tuple>
#include <vector>
struct State {
    int owner=0, epoch=1;
    std::array<int,3> tokens{1,0,0};
    bool quorum=true;
    unsigned mask=0;
    std::array<int,2> counts{0,0};
    auto key() const { return std::tie(owner,epoch,tokens,quorum,mask,counts); }
    bool operator<(const State& rhs) const { return key()<rhs.key(); }
};
struct Result { bool violation=false; int states=0, edges=0, accepted=0, rejected=0, exhausted=0; };
Result explore(int mutation) {
    std::vector<State> queue{State{}};
    std::set<State> seen{State{}};
    Result r;
    auto enqueue=[&](const State& s){ ++r.edges; if(seen.insert(s).second) queue.push_back(s); };
    for(std::size_t i=0;i<queue.size();++i) {
        const State s=queue[i];
        State next=s; next.quorum=!s.quorum; enqueue(next);
        for(int n=0;n<3;++n) {
            next=s; next.tokens[n]=0; enqueue(next);
            if(s.quorum && n==s.owner) {next=s; next.tokens[n]=s.epoch; enqueue(next);}
            if(s.quorum && n!=s.owner) {
                if(s.epoch==4) ++r.exhausted;
                else {next=s; next.owner=n; ++next.epoch; next.tokens[n]=next.epoch; if(mutation==3) next.mask=0; enqueue(next);}
            }
            for(int c=0;c<2;++c) {
                unsigned bit=1u<<c;
                bool current=s.owner==n && s.tokens[n]==s.epoch;
                bool allow=s.tokens[n]!=0 && (mutation==2 || current) && (mutation==1 || s.quorum) && !(s.mask&bit);
                if(!allow) {++r.rejected; continue;}
                next=s; ++next.counts[c];
                if(!s.quorum || !current || next.counts[c]>1) {r.violation=true; return r;}
                ++r.accepted; next.mask|=bit; enqueue(next);
            }
        }
    }
    r.states=static_cast<int>(seen.size()); return r;
}
int main() {
    const Result r=explore(0);
    if(r.violation || r.states!=592 || r.edges!=3068 || r.accepted!=148 || r.rejected!=3404 || r.exhausted!=336) return EXIT_FAILURE;
    for(int m=1;m<=3;++m) if(!explore(m).violation) return EXIT_FAILURE;
    std::cout << "HOST_ONLY states=" << r.states << " edges=" << r.edges << " admitted=" << r.accepted << " rejected=" << r.rejected << " exhausted=" << r.exhausted << " mutants=3/3\n";
}
