// HOST_ONLY bounded closure model, not an implementation of compiler invalidation.
#include <array>
#include <cstdint>
#include <iostream>
#include <stdexcept>
using Mask=std::uint16_t;
constexpr unsigned N=3, K=4, V=N*K;
enum Stage : unsigned { Deploy, Link, Compile, Uncertain };
enum Edge : unsigned { Absent, Shared, Static, Unclassified };
constexpr Mask bit(unsigned node,Stage stage){return static_cast<Mask>(1u<<(K*node+stage));}
using Edges=std::array<Edge,6>;
using Graph=std::array<Mask,V>;
constexpr std::array<unsigned,6> from{0,0,1,1,2,2},to{1,2,0,2,0,1};
static void require(bool ok){if(!ok)throw std::runtime_error("closure invariant failed");}
static Graph graph(const Edges& edges){
    Graph g{};
    for(unsigned i=0;i<N;++i){
        g[K*i+Uncertain]|=bit(i,Compile);
        g[K*i+Compile]|=bit(i,Link);
        g[K*i+Link]|=bit(i,Deploy);
    }
    for(unsigned e=0;e<6;++e){
        if(edges[e]==Absent)continue;
        auto a=from[e],b=to[e];
        g[K*a+Deploy]|=bit(b,Deploy);
        g[K*a+Uncertain]|=bit(b,Uncertain);
        if(edges[e]==Static)g[K*a+Link]|=bit(b,Link);
        if(edges[e]==Unclassified)g[K*a+Link]|=bit(b,Uncertain);
    }
    return g;
}
// Monotone worklist: each newly discovered state is processed at most once.
static Mask plan(const Graph& g, Mask seed){
    Mask seen=seed,pending=seed; unsigned processed=0;
    while(pending){
        unsigned i=0;while(!(pending&(1u<<i)))++i;
        pending=static_cast<Mask>(pending&~(1u<<i));
        Mask added=static_cast<Mask>(g[i]&~seen);
        seen|=added;pending|=added;++processed;
    }
    require(processed<=V);return seen;
}
// Independently written direct rule closure, not a second traversal of Graph.
static Mask oracle(const Edges& e, Mask seed){
    Mask s=seed;
    for(unsigned round=0;round<=V;++round){
        Mask t=s;
        for(unsigned i=0;i<N;++i){
            if(s&bit(i,Uncertain))t|=bit(i,Compile);
            if(s&bit(i,Compile))t|=bit(i,Link);
            if(s&bit(i,Link))t|=bit(i,Deploy);
        }
        for(unsigned x=0;x<6;++x){
            if(e[x]==Absent)continue;
            const unsigned a=from[x],b=to[x];
            if(s&bit(a,Deploy))t|=bit(b,Deploy);
            if(s&bit(a,Uncertain))t|=bit(b,Uncertain);
            if(e[x]==Static && (s&bit(a,Link)))t|=bit(b,Link);
            if(e[x]==Unclassified && (s&bit(a,Link)))t|=bit(b,Uncertain);
        }
        if(t==s)return t;
        s=t;
    }
    throw std::runtime_error("fixed point bound exceeded");
}
static Mask seeds(unsigned code){
    Mask s=0;
    for(unsigned i=0;i<N;++i){unsigned k=code%5;code/=5;if(k)s|=bit(i,static_cast<Stage>(k-1));}
    return s;
}
static bool admitted(Mask closure,unsigned approvals){
    for(unsigned i=0;i<N;++i)if((closure&bit(i,Deploy)) && !(approvals&(1u<<i)))return false;
    return true;
}
int main(){
    std::uint64_t graphs=0,cases=0,approvals=0;
    for(unsigned x=0;x<4096;++x){
        unsigned d=x;Edges e{};for(auto& v:e){v=static_cast<Edge>(d%4);d/=4;}
        auto g=graph(e);++graphs;
        for(unsigned y=0;y<125;++y){
            Mask s=seeds(y),p=plan(g,s),q=oracle(e,s);require(p==q && (p&s)==s && plan(g,p)==p);++cases;
            unsigned required=0;
            for(unsigned i=0;i<N;++i){
                if(q&bit(i,Deploy))required|=1u<<i;
                require(!(p&bit(i,Compile)) || (p&bit(i,Link)));
                require(!(p&bit(i,Link)) || (p&bit(i,Deploy)));
            }
            for(unsigned a=0;a<8;++a){require(admitted(p,a)==((required&a)==required));++approvals;}
        }
    }
    // 0->1->2->0, shared implementation change: rebuild only provider;
    // all three deployment closures change. Static cycle propagates relinks.
    Edges cycle{Shared,Absent,Absent,Shared,Shared,Absent};
    Mask p=plan(graph(cycle),bit(0,Compile));
    require((p&bit(0,Link)) && !(p&bit(1,Link)) && !(p&bit(2,Link)));
    require(!admitted(p,6) && admitted(p,7));
    cycle={Static,Absent,Absent,Static,Static,Absent};p=plan(graph(cycle),bit(0,Compile));
    require((p&bit(1,Link)) && (p&bit(2,Link)) && !(p&bit(1,Compile)) && !(p&bit(2,Compile)));
    cycle={Unclassified,Absent,Absent,Shared,Shared,Absent};p=plan(graph(cycle),bit(0,Compile));
    require((p&bit(0,Uncertain)) && (p&bit(1,Compile)) && (p&bit(2,Compile)));
    std::cout<<"HOST_ONLY graphs="<<graphs<<" cases="<<cases<<" approval_masks="<<approvals<<" cycle_controls=3 PASS\n";
}
