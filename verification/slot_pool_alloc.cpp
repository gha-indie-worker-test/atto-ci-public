// Count C++ allocation calls during slot operations, not malloc or OS allocations.
#define PUBLICATION_SLOT_POOL_NO_MAIN
#include "publication_slot_pool.cpp"
#undef PUBLICATION_SLOT_POOL_NO_MAIN
#include <new>
thread_local bool measure=false;
thread_local uint64_t calls=0;
void* operator new(std::size_t n){if(measure)++calls;if(auto p=std::malloc(n?n:1))return p;throw std::bad_alloc();}
void* operator new[](std::size_t n){return ::operator new(n);}
void* operator new(std::size_t n,std::align_val_t a){if(measure)++calls;void* p=nullptr;if(posix_memalign(&p,static_cast<std::size_t>(a),n?n:1)==0)return p;throw std::bad_alloc();}
void* operator new[](std::size_t n,std::align_val_t a){return ::operator new(n,a);}
[[gnu::noinline]] void operator delete(void* p) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete[](void* p) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete(void* p,std::size_t) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete[](void* p,std::size_t) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete(void* p,std::align_val_t) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete[](void* p,std::align_val_t) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete(void* p,std::size_t,std::align_val_t) noexcept{std::free(p);}
[[gnu::noinline]] void operator delete[](void* p,std::size_t,std::align_val_t) noexcept{std::free(p);}
int main(){
  using S=Pool::Status;
  measure=true;auto* a=::operator new(16);auto* b=::operator new(64,std::align_val_t{64});::operator delete(a);::operator delete(b,std::align_val_t{64});measure=false;check(calls==2);calls=0;
  Pool p({0,0});std::atomic<bool> start=false;std::atomic<uint64_t> total=0,alloc=0,ok=0,full=0,stale=0,pinfull=0;
  std::array<std::thread,4> workers;
  for(auto& t:workers)t=std::thread([&]{while(!start.load(std::memory_order_acquire))std::this_thread::yield();measure=true;for(int i=0;i<25000;++i){auto pin=p.pin();++total;if(pin){auto s=pin->read();++total;check(s&&s->payload==payload(s->version));auto moved=std::move(*pin);check(!pin->read());++total;check(moved.read()==s);++total;moved.reset();++total;}else ++pinfull;auto s=p.read();++total;auto r=p.publish(s.version,payload(s.version+1));++total;if(r==S::ok)++ok;else if(r==S::full)++full;else if(r==S::stale)++stale;else std::abort();check(p.publish(s.version,0,false)==S::invalid);++total;}measure=false;alloc+=calls;});
  start.store(true,std::memory_order_release);for(auto& t:workers)t.join();check(ok+full+stale==100000&&p.read().version==ok&&alloc==0);
  std::cout<<"calls="<<total<<" allocations="<<alloc<<" ok="<<ok<<" full="<<full<<" stale="<<stale<<" pinfull="<<pinfull<<" controls=2\n";
}
