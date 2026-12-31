// Sequential adapter over the concrete native lifecycle reference.
#define FENCED_RECLAIM_NO_MAIN
#include "fenced_reclaim.cpp"
#undef FENCED_RECLAIM_NO_MAIN
int main(){
  using S=Op::Status;
  std::shared_ptr<Census> count; std::unique_ptr<Endpoint> e;
  std::array<std::optional<Op>,2> ops; std::array<std::optional<Pin>,2> pins;
  U owner=0,v,p; unsigned k,i,j;
  while(std::cin>>k>>i>>j>>v>>p){
    const char* status="ok"; U x=0,y=0;
    auto snap=[&](std::optional<Snapshot> s){if(s){x=s->version;y=s->payload;}else status="empty";};
    if(k==0){for(auto& t:pins)t.reset();for(auto& o:ops)o.reset();e.reset();count=std::make_shared<Census>();e=std::make_unique<Endpoint>(count,v);owner=0;status="reset";}
    else{check(e&&i<2&&j<2);switch(k){
      case 1: if(ops[i])status="occupied";else{auto o=e->begin();if(o)ops[i].emplace(std::move(*o));else status="rejected";}break;
      case 2: if(!ops[i])status="empty";else ops[i].reset();break;
      case 3: if(!ops[i])status="empty";else{auto t=ops[i]->pin();if(!t)status="rejected";else{auto token=t->token();owner=token.owner;x=token.index;y=token.generation;check(!pins[x]);pins[x].emplace(std::move(*t));}}break;
      case 4: if(!pins[i])status="empty";else pins[i].reset();break;
      case 5: snap(ops[i]?ops[i]->read():std::nullopt);break;
      case 6: snap(pins[i]?pins[i]->read():std::nullopt);break;
      case 7: if(!ops[i])status="empty";else switch(ops[i]->publish(v,p)){case S::ok:break;case S::stale:status="stale";break;case S::full:status="full";break;case S::exhausted:status="exhausted";break;case S::retired:status="retired";break;case S::closed:std::abort();}break;
      case 8:e->retire();break;
      case 9:snap(ops[i]?ops[i]->read_token({p?owner:0,v,j}):std::nullopt);break;
      default:std::abort();}}
    std::cout<<status<<','<<x<<','<<y<<','<<count->freed.load()<<'\n';
  }
}
