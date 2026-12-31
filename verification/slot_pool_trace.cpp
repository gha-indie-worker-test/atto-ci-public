// Sequential trace adapter over the concrete native pool; not a concurrency test.
#define PUBLICATION_SLOT_POOL_NO_MAIN
#include "publication_slot_pool.cpp"
#undef PUBLICATION_SLOT_POOL_NO_MAIN
int main(){
  using S=Pool::Status;std::unique_ptr<Pool> p;std::array<std::optional<Pool::Pin>,2> pins;
  unsigned op,h,valid;uint64_t v,x;
  while(std::cin>>op>>h>>v>>x>>valid){
    const char* status="ok";Snapshot s{};
    if(op==5){for(auto& pin:pins)pin.reset();p=std::make_unique<Pool>(Snapshot{v,x});status="reset";s=p->read();}
    else{check(p!=nullptr&&h<2);s=p->read();switch(op){
      case 0: break;
      case 1: if(pins[h])status="occupied";else{pins[h]=p->pin();check(pins[h].has_value());}break;
      case 2: if(!pins[h])status="empty";else pins[h].reset();break;
      case 3: if(!pins[h])status="empty";else s=*pins[h]->read();break;
      case 4: {auto r=p->publish(v,x,valid!=0);switch(r){case S::ok:break;case S::stale:status="stale";break;case S::exhausted:status="exhausted";break;case S::full:status="full";break;case S::invalid:status="invalid";break;}s=p->read();break;}
      default:std::abort();}}
    std::cout<<status<<','<<s.version<<','<<s.payload<<'\n';
  }
}
