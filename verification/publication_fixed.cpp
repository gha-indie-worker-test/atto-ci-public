// Host reference: full-width inline state protected by a mutex.
// No borrowed state escapes, no per-operation heap allocation in this source.
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
#include <array>
struct Snapshot { std::uint64_t version, payload; bool operator==(const Snapshot&) const = default; };
struct Result { bool accepted; Snapshot state; };
constexpr auto cap=std::numeric_limits<std::uint64_t>::max();
void check(bool p) { if(!p) std::abort(); }
class Publication {
  mutable std::mutex gate_;
  Snapshot state_;
public:
  explicit Publication(Snapshot initial):state_(initial){}
  Snapshot read() const { std::lock_guard lock(gate_); return state_; }
  Result publish(std::uint64_t observed, std::uint64_t proposed, bool valid) {
    std::lock_guard lock(gate_);
    if(!valid || observed!=state_.version || state_.version==cap) return {false,state_};
    state_={state_.version+1,proposed};
    return {true,state_};
  }
};
constexpr std::uint64_t payload(std::uint64_t v) { return v*0x9e3779b97f4a7c15ULL; }
#ifndef PUBLICATION_FIXED_NO_MAIN
int main() {
  Publication edge({cap-1,42});
  auto retained=edge.read();
  auto a=edge.publish(cap-1,99,true); check(a.accepted && a.state==Snapshot{cap,99});
  check(!edge.publish(cap,100,true).accepted && edge.read()==a.state);
  check(retained==Snapshot{cap-1,42});
  check(!edge.publish(cap-1,0,true).accepted && edge.read()==a.state);
  Publication box({0,0}); check(!box.publish(0,10,false).accepted && box.read()==Snapshot{0,0});
  constexpr int writers=4, quota=25000;
  std::atomic<bool> start=false, done=false;
  std::atomic<std::uint64_t> rejected=0, reads=0;
  std::array<std::thread,writers> ts;
  for(auto& t:ts) t=std::thread([&]{
    while(!start.load(std::memory_order_acquire)) std::this_thread::yield();
    for(int i=0;i<quota;) {
      auto s=box.read(); auto r=box.publish(s.version,payload(s.version+1),true);
      if(r.accepted) {check(r.state==Snapshot{s.version+1,payload(s.version+1)});++i;}
      else { check(r.state.version>s.version); ++rejected; }
    }
  });
  std::thread observer([&]{
    while(!start.load(std::memory_order_acquire)) std::this_thread::yield();
    std::uint64_t last=0;
    do {auto s=box.read();check(s.version>=last && s.payload==payload(s.version));last=s.version;++reads;}while(!done.load(std::memory_order_acquire));
  });
  start.store(true,std::memory_order_release);
  for(auto& t:ts)t.join();
  done.store(true,std::memory_order_release);observer.join();
  auto s=box.read();check(s==Snapshot{writers*quota,payload(writers*quota)});
  check(!box.publish(s.version-1,0,true).accepted && box.read()==s);
  std::cout<<"published="<<s.version<<" rejected="<<rejected<<" reads="<<reads<<" snapshot_bytes="<<sizeof(Snapshot)<<" object_bytes="<<sizeof(Publication)<<'\n';
}
#endif
