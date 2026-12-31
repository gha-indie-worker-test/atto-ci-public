// Standalone harness for the abstract lease model, not backend refinement.
// Include the same transition implementation without its original test entry point.
#define LEASE_MODEL_NO_MAIN
#include "lease_state_model.cpp"
#undef LEASE_MODEL_NO_MAIN
#include <cstdlib>
#include <limits>

Result oracle(State s, Request r) {
  const bool clock = r.now >= 0 && r.now <= max_time && r.now >= s.watermark;
  const bool live = clock && !s.settled;
  const bool owns = r.token > 0 && r.token == s.epoch && r.now < s.deadline;
  const auto sum = static_cast<std::int64_t>(r.now) + r.arg;
  switch (r.op) {
    case Op::Claim:
      if (live && r.now >= s.deadline && r.arg > 0 && sum <= max_time && s.epoch < max_epoch)
        return {true, {r.now, static_cast<int>(sum), s.epoch + 1, false}};
      break;
    case Op::Renew:
      if (live && owns && r.arg > s.deadline && r.arg <= max_time)
        return {true, {r.now, r.arg, s.epoch, false}};
      break;
    case Op::Complete:
      if (live && owns) return {true, {r.now, s.deadline, s.epoch, true}};
      break;
  }
  return {false, s};
}
bool equivalent(Result a, Result b) { return a.ok == b.ok && a.state == b.state; }
int main() {
  std::uint64_t cases=0, accepted=0, reject_all_detected=0;
  std::array<std::uint64_t,6> caught{};
  const std::array<int,12> times={std::numeric_limits<int>::min(),-1,0,1,2,3,4,5,6,7,8,std::numeric_limits<int>::max()};
  const std::array<int,8> tokens={std::numeric_limits<int>::min(),-1,0,1,2,3,4,std::numeric_limits<int>::max()};
  for(int w=0;w<=max_time;++w)for(int d=0;d<=max_time;++d)for(int e=0;e<=max_epoch;++e)for(bool settled:{false,true}) {
    State s{w,d,e,settled};
    for(Op op:{Op::Claim,Op::Renew,Op::Complete})for(int now:times)for(int arg:times)for(int token:tokens) {
      Request r{op,now,arg,token}; auto expected=oracle(s,r); auto actual=step(s,r);
      ++cases; accepted+=expected.ok;
      if(!equivalent(actual,expected)) std::abort();
      reject_all_detected+=!equivalent({false,s},expected);
      for(int m=1;m<=6;++m) caught[m-1]+=!equivalent(step(s,r,m),expected);
    }
  }
  if(!reject_all_detected) std::abort();
  for(auto n:caught) if(!n) std::abort();
  std::cout<<"cases="<<cases<<" accepted="<<accepted<<" rejected="<<cases-accepted<<" mutants=";
  for(auto n:caught) std::cout<<n<<' ';
  std::cout<<"reject_all="<<reject_all_detected<<'\n';
}
