// Process-local nonreusing owner identities. No restart/distributed uniqueness claim.
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <optional>
#include <thread>
#include <vector>
using U = std::uint64_t;
constexpr U maxid = std::numeric_limits<U>::max();
void require(bool x) { if (!x) std::abort(); }
class OwnerIds {
  std::atomic<U> last_;
public:
  explicit OwnerIds(U last=0):last_(last){}
  std::optional<U> allocate() noexcept {
    U old=last_.load(std::memory_order_relaxed);
    while(old!=maxid) {
      if(last_.compare_exchange_weak(old,old+1,std::memory_order_relaxed)) return old+1;
    }
    return std::nullopt;
  }
};
void census(U first, unsigned count, unsigned per_thread) {
  OwnerIds ids(first);
  std::array<std::vector<U>,4> out;
  std::array<std::thread,4> workers;
  std::atomic<unsigned> rejected=0;
  for(unsigned i=0;i<workers.size();++i){
    out[i].reserve(per_thread);
    workers[i]=std::thread([&,i]{for(unsigned j=0;j<per_thread;++j){auto v=ids.allocate();if(v)out[i].push_back(*v);else ++rejected;}});
  }
  for(auto& t:workers)t.join();
  std::vector<U> all;for(auto& v:out)all.insert(all.end(),v.begin(),v.end());
  std::sort(all.begin(),all.end()); require(all.size()==count);
  for(unsigned i=0;i<count;++i)require(all[i]==first+U(i)+1);
  require(rejected==4*per_thread-count);
  if(first==maxid-count){for(int i=0;i<100;++i)require(!ids.allocate());}
  std::cout<<"issued="<<all.size()<<" rejected="<<rejected<<'\n';
}
int main(){census(0,100000,25000);census(maxid-257,257,1000);census(maxid,0,1000);}
