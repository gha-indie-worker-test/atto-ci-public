#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
using Matrix=std::array<std::array<bool,4>,4>;
static void need(bool b){if(!b)std::abort();}
struct Result{bool acyclic;std::array<unsigned,4> rank;};
static Result rank_pending(const Matrix& g){
    std::array<unsigned,4> degree{},order{},rank{};
    unsigned head=0,tail=0;
    for(unsigned i=0;i<4;++i)for(unsigned j=0;j<4;++j)if(g[i][j])++degree[j];
    for(unsigned i=0;i<4;++i)if(!degree[i])order[tail++]=i;
    while(head<tail){unsigned i=order[head++];for(unsigned j=0;j<4;++j)if(g[i][j]&&!--degree[j])order[tail++]=j;}
    if(tail!=4)return {false,{}};
    while(tail){unsigned i=order[--tail];for(unsigned j=0;j<4;++j)if(g[i][j])rank[i]=std::max(rank[i],rank[j]+1);}
    return {true,rank};
}
static bool cyclic(Matrix g){
    for(unsigned k=0;k<4;++k)for(unsigned i=0;i<4;++i)for(unsigned j=0;j<4;++j)g[i][j]=g[i][j]||(g[i][k]&&g[k][j]);
    for(unsigned i=0;i<4;++i)if(g[i][i])return true;
    return false;
}
int main(){unsigned dag=0,cycles=0,rank_edges=0;
    for(std::uint32_t mask=0;mask<65536;++mask){Matrix g{};
        for(unsigned i=0;i<4;++i)for(unsigned j=0;j<4;++j)g[i][j]=(mask>>(4*i+j))&1u;
        auto r=rank_pending(g);need(r.acyclic!=cyclic(g));
        if(!r.acyclic){++cycles;continue;}++dag;
        for(unsigned i=0;i<4;++i){need(r.rank[i]<4);unsigned exact=0;
            for(unsigned j=0;j<4;++j)if(g[i][j]){need(r.rank[i]>r.rank[j]);exact=std::max(exact,r.rank[j]+1);++rank_edges;}
            need(r.rank[i]==exact);
        }
    }
    need(dag==543&&cycles==64993);
    std::printf("CBC_PENDING_RANK_PASS graphs=65536 dag=%u cyclic=%u rank_edges=%u\n",dag,cycles,rank_edges);
}
