// Test the actual merged host ledger. Not guest or allocator qualification.
#include "MultiPoolReservationLedgerV1.hpp"
#include <barrier>
#include <iostream>
#include <stdexcept>
#include <thread>
#include <vector>
using U=std::uint64_t;
using W=unsigned __int128;
using L=atto_multi_pool_v1::Ledger<2,3>;
constexpr U V[]={0,1,2,0x7fffffffffffffffULL,0x8000000000000000ULL,~U{1},~U{0}};
void req(bool b){if(!b)throw std::runtime_error("history mismatch");}
U seed=0x3c6ef372fe94f82bULL;
U draw(U n){seed^=seed<<13;seed^=seed>>7;seed^=seed<<17;return seed%n;}
struct Record{L::Counts amount;bool live;};
L::Counts total(const std::vector<Record>& model,L::Counts cap){
    W a=0,b=0;for(const auto& x:model)if(x.live){a+=x.amount[0];b+=x.amount[1];}
    req(a<=cap[0]&&b<=cap[1]);return {static_cast<U>(a),static_cast<U>(b)};
}
void races(){
    for(int round=0;round<64;++round){
        L l({2,2});L foreign({2,2});
        std::array<std::optional<L::Receipt>,4> receipts;
        std::barrier start(4);std::array<std::thread,4> t;
        for(int i=0;i<4;++i)t[i]=std::thread([&,i]{start.arrive_and_wait();auto r=l.reserve({1,1});if(r)receipts[i].emplace(std::move(*r));});
        for(auto& w:t)w.join();
        unsigned admitted=0;for(auto& r:receipts)if(r){++admitted;req(!foreign.acknowledge_reclaim(*r));}
        req(admitted==2&&l.used()==L::Counts{2,2}&&foreign.used()==L::Counts{});
        for(auto& r:receipts)if(r){
            bool a=false,b=false;std::barrier gate(2);
            std::thread x([&]{gate.arrive_and_wait();a=l.acknowledge_reclaim(*r);});
            std::thread y([&]{gate.arrive_and_wait();b=l.acknowledge_reclaim(*r);});
            x.join();y.join();req(a!=b);
        }
        req(l.used()==L::Counts{});
    }
}
int main(){
    unsigned histories=0,calls=0,accepted=0,denied=0;
    for(U c0:V)for(U c1:V){
        L::Counts cap{c0,c1};L ledger(cap);std::vector<Record> model;
        std::vector<L::Receipt> receipts;receipts.reserve(512);++histories;
        for(unsigned k=0;k<512;++k){
            const bool book=draw(3)!=0;bool want=false,got=false;U mask=0,a0=0,a1=0,index=0;
            if(book){
                mask=draw(4);a0=V[draw(7)];a1=V[draw(7)];
                L::Counts debit{mask&1?a0:0,mask&2?a1:0};
                auto used=total(model,cap);unsigned live=0;for(auto x:model)if(x.live)++live;
                want=mask!=0&&live<3&&W(used[0])+debit[0]<=c0&&W(used[1])+debit[1]<=c1;
                auto receipt=ledger.reserve({mask&1?std::optional<U>{a0}:std::nullopt,mask&2?std::optional<U>{a1}:std::nullopt});
                got=bool(receipt);req(got==want);
                if(got){model.push_back({debit,true});receipts.push_back(std::move(*receipt));}
            }else{
                const U span=model.size()<8?model.size():8;
                index=span?model.size()-1-draw(span):0;
                if(!model.empty()){want=model[index].live;got=ledger.acknowledge_reclaim(receipts[index]);req(got==want);if(got)model[index].live=false;}
            }
            auto used=total(model,cap);req(ledger.used()==used);
            ++calls;if(got)++accepted;else ++denied;
            std::cout<<histories<<' '<<k<<' '<<book<<' '<<mask<<' '<<a0<<' '<<a1<<' '<<index<<' '<<got<<' '<<used[0]<<' '<<used[1]<<'\n';
        }
        for(std::size_t i=0;i<model.size();++i){req(ledger.acknowledge_reclaim(receipts[i])==model[i].live);}
        req(ledger.used()==L::Counts{});
    }
    races();req(accepted>0&&denied>0);
    std::cerr<<"LEDGER_HISTORY_PASS histories="<<histories<<" calls="<<calls<<" accepted="<<accepted<<" denied="<<denied<<" races=64\n";
}
