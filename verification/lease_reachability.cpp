#define LEASE_MODEL_NO_MAIN
#include "lease_state_model.cpp"
#undef LEASE_MODEL_NO_MAIN
#include <cstdlib>
#include <queue>
#include <set>
#include <tuple>

using Key = std::tuple<int,int,int,bool>;
Key key(State s) { return {s.watermark,s.deadline,s.epoch,s.settled}; }
Key rank(State s) { return {s.epoch,s.deadline,s.watermark,s.settled}; }
void require(bool condition) { if (!condition) std::abort(); }
bool characterized(State s) {
  if (s.epoch == 0) return s == State{0,0,0,false};
  return s.epoch >= 1 && s.epoch <= max_epoch &&
         s.watermark >= s.epoch-1 && s.watermark < s.deadline &&
         s.deadline <= max_time;
}
int main() {
  std::set<Key> visited;
  std::queue<State> todo;
  State initial{0,0,0,false};
  visited.insert(key(initial)); todo.push(initial);
  std::uint64_t transitions=0, accepted=0, rejected=0;
  std::array<std::uint64_t,3> by_op{};
  while (!todo.empty()) {
    State s=todo.front(); todo.pop();
    require(characterized(s));
    for (Op op:{Op::Claim,Op::Renew,Op::Complete})
      for (int now=-1;now<=max_time+1;++now)
        for (int arg=-1;arg<=max_time+1;++arg)
          for (int token=-1;token<=max_epoch+1;++token) {
            Request r{op,now,arg,token}; auto v=step(s,r); ++transitions;
            if (!v.ok) { ++rejected; require(v.state==s); continue; }
            ++accepted; ++by_op[static_cast<int>(op)];
            require(!s.settled && characterized(v.state));
            require(v.state.watermark>=s.watermark);
            require(v.state.epoch==s.epoch+(op==Op::Claim ? 1 : 0));
            require(rank(s)<rank(v.state));
            if (visited.insert(key(v.state)).second) todo.push(v.state);
          }
  }
  std::uint64_t expected=0;
  for(int w=0;w<=max_time;++w)for(int d=0;d<=max_time;++d)
    for(int e=0;e<=max_epoch;++e)for(bool settled:{false,true}) {
      State s{w,d,e,settled}; bool want=characterized(s);
      require((visited.count(key(s))!=0)==want); expected+=want;
    }
  require(accepted+rejected==transitions);
  std::cout<<"reachable="<<visited.size()<<" characterized="<<expected
           <<" transitions="<<transitions<<" accepted="<<accepted
           <<" rejected="<<rejected<<" claim="<<by_op[0]
           <<" renew="<<by_op[1]<<" complete="<<by_op[2]<<'\n';
}
