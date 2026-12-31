// Independent C++20 finite host reference. No production or distributed proof.
#include <array>
#include <cassert>
#include <compare>
#include <iostream>
#include <set>
#include <vector>
#include <stdexcept>
using A=std::array<int,2>;
enum Phase { active,fenced,dormant,initializing };
enum Kind { crash,idle,move,retire,reserve,restore,publish,abort_activation,pin,unpin,inspect,admit,commit,reply };
enum Outcome { denied,observed,accepted,replay,committed,replied,closed,retired,reserved,restored,published,aborted,pinned,unpinned };
struct State { Phase phase=active; int gen=1,host=0,target=0; bool loaded=false; A pending{},receipts{}; int balance=0; bool held=false; auto operator<=>(const State&) const=default; };
struct Action { Kind kind; int id=0,value=0,gen=0,host=0; };
struct Edge { State next; Outcome out; };
std::vector<Action> actions(){std::vector<Action> v;for(int k=crash;k<=inspect;++k)v.push_back({static_cast<Kind>(k)});for(int i=0;i<2;++i)for(int p=1;p<=2;++p){v.push_back({admit,i,p});for(int g=1;g<=3;++g)for(int h=0;h<2;++h){v.push_back({commit,i,p,g,h});v.push_back({reply,i,p,g,h});}}return v;}
// Mutants 1..7 omit generation, host, payload, atomicity, pin, queue, restore guards.
Edge advance(const State& s,Action a,int m){State t=s;auto result=denied;const bool live=s.phase==active;const bool authority=(a.gen==s.gen||m==1)&&(a.host==s.host||m==2);const bool queued=s.pending[0]||s.pending[1];switch(a.kind){
case admit: if(live){if(s.receipts[a.id]){if(s.receipts[a.id]==a.value||m==3)result=replay;}else if(!s.pending[a.id]){t.pending[a.id]=a.value;result=accepted;}}break;
case commit: if(live&&authority&&s.pending[a.id]==a.value&&!s.receipts[a.id]){t.pending[a.id]=0;t.receipts[a.id]=a.value;t.balance+=a.value*(m==4?2:1);result=committed;}break;
case reply: if(live&&authority&&s.receipts[a.id]==a.value)result=replied;break;
case pin: if(live&&!s.held){t.held=true;result=pinned;}break;
case unpin: if(live&&s.held){t.held=false;result=unpinned;}break;
case idle: case move: if(live&&(!s.held||m==5)&&(!queued||m==6)){t.phase=fenced;t.target=a.kind==move?1-s.host:s.host;result=closed;}break;
case crash: if(live){t.phase=fenced;t.pending={};t.held=false;t.target=1-s.host;result=closed;}break;
case retire: if(s.phase==fenced&&!queued&&!s.held){t.phase=dormant;t.loaded=false;result=retired;}break;
case reserve: if(s.phase==dormant&&s.gen<3){t.phase=initializing;++t.gen;t.host=s.target;t.loaded=false;result=reserved;}break;
case restore: if(s.phase==initializing&&!s.loaded){t.loaded=true;result=restored;}break;
case publish: if(s.phase==initializing&&(s.loaded||m==7)){t.phase=active;result=published;}break;
case abort_activation: if(s.phase==initializing){t.phase=dormant;t.loaded=false;result=aborted;}break;
case inspect: result=observed;break;
}return {t,result};}
bool valid(const State&s,const Action&a,const Edge&e){const auto&t=e.next;auto r=e.out;if(t.balance!=t.receipts[0]+t.receipts[1])return false;int changes=0;for(int i=0;i<2;++i)if(t.receipts[i]!=s.receipts[i]){++changes;if(s.receipts[i]||i!=a.id||t.receipts[i]!=a.value||s.pending[i]!=a.value)return false;}if(changes!=(r==committed))return false;if((r==committed||r==replied)&&(s.phase!=active||a.gen!=s.gen||a.host!=s.host))return false;if((r==replay||r==replied)&&s.receipts[a.id]!=a.value)return false;if((r==replay||r==replied||r==denied||r==observed)&&s!=t)return false;if(r==closed&&a.kind!=crash&&(s.held||s.pending[0]||s.pending[1]))return false;if(t.phase!=active&&(t.held||t.pending[0]||t.pending[1]))return false;if(r==published&&(!s.loaded||s.phase!=initializing))return false;if(t.host!=s.host&&r!=reserved)return false;if(t.gen-s.gen!=(r==reserved))return false;if(r==reserved&&s.phase!=dormant)return false;return true;}
struct Stats {size_t states=0,edges=0;std::array<size_t,9> coverage{};bool failure=false;};
Stats explore(int m){std::set<State> visited;std::vector<State> q{State{}};visited.insert(q[0]);Stats stats;const auto as=actions();for(size_t i=0;i<q.size();++i){State s=q[i];for(auto a:as){auto e=advance(s,a,m);++stats.edges;if(!valid(s,a,e)){stats.failure=true;return stats;}auto r=e.out;auto&c=stats.coverage;if(r==committed)++c[0];if(r==replied)++c[1];if(r==replay&&s.gen>1&&s.host==1)++c[2];if(r==denied&&a.kind==reply&&s.phase==active&&s.receipts[a.id]==a.value){if(a.gen!=s.gen&&a.host==s.host)++c[3];if(a.gen==s.gen&&a.host!=s.host)++c[4];}if(r==aborted)++c[5];if(a.kind==move&&r==closed)++c[6];if(a.kind==idle&&r==denied&&s.phase==active){if(s.held)++c[7];if(s.pending[0]||s.pending[1])++c[8];}if(visited.insert(e.next).second)q.push_back(e.next);}}stats.states=visited.size();return stats;}
int main(){auto s=explore(0);const std::array<size_t,9> expected{200,200,80,400,200,72,45,125,160};if(s.failure||s.states!=502||s.edges!=31626||s.coverage!=expected)throw std::runtime_error("baseline mismatch");for(int m=1;m<=7;++m)if(!explore(m).failure)throw std::runtime_error("undetected mutant");std::cout<<"PASS states="<<s.states<<" edges="<<s.edges<<" mutants=7 coverage=";for(auto c:s.coverage)std::cout<<c<<',';std::cout<<'\n';}
