#include <array>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
// Host condition-variable reference; not an actor scheduler or weighted ledger.
static void check(bool b){if(!b)std::abort();}
class Gate final {
public:
    enum class Result { invalid, granted, cancelled };
    struct Ticket { unsigned p=3; std::uint64_t epoch=0; };
private:
    enum class Phase { idle, waiting, granted, active, cancelled };
    struct Record { std::uint64_t epoch=0; Phase phase=Phase::idle; bool parked=false; };
    std::array<Record,3> r_{}; std::array<unsigned,3> q_{};
    unsigned len_=0, used_=0; bool closed_=false;
    std::mutex mu_; std::condition_variable cv_, observer_;
    bool valid(Ticket t) const {return t.p<3&&t.epoch&&r_[t.p].epoch==t.epoch;}
    void erase(unsigned at){for(unsigned i=at+1;i<len_;++i)q_[i-1]=q_[i];--len_;}
    void pump(){while(!closed_&&used_<2&&len_){auto p=q_[0];erase(0);r_[p].phase=Phase::granted;++used_;}cv_.notify_all();observer_.notify_all();}
public:
    bool request(unsigned p,Ticket& t){std::lock_guard<std::mutex> l(mu_);t={};
        if(closed_||p>=3||r_[p].phase!=Phase::idle||r_[p].epoch==std::numeric_limits<std::uint64_t>::max())return false;
        auto& r=r_[p];++r.epoch;r.phase=Phase::waiting;q_[len_++]=p;t={p,r.epoch};pump();return true;}
    Result take(Ticket t){std::unique_lock<std::mutex> l(mu_);
        if(!valid(t))return Result::invalid;
        auto& r=r_[t.p];if(r.parked||r.phase==Phase::idle||r.phase==Phase::active)return Result::invalid;
        if(r.phase==Phase::waiting){r.parked=true;observer_.notify_all();cv_.wait(l,[&]{return r.phase!=Phase::waiting;});r.parked=false;}
        if(r.phase==Phase::granted){r.phase=Phase::active;return Result::granted;}
        if(r.phase==Phase::cancelled){r.phase=Phase::idle;return Result::cancelled;}
        std::abort();}
    bool cancel(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t))return false;auto& r=r_[t.p];
        if(r.phase==Phase::waiting){unsigned i=0;while(i<len_&&q_[i]!=t.p)++i;check(i<len_);erase(i);}
        else if(r.phase==Phase::granted){check(used_);--used_;}else return false;
        r.phase=Phase::cancelled;pump();return true;}
    bool finish(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t)||r_[t.p].phase!=Phase::active)return false;
        r_[t.p].phase=Phase::idle;check(used_);--used_;pump();return true;}
    void close(){std::lock_guard<std::mutex> l(mu_);closed_=true;len_=0;
        for(auto& r:r_){if(r.phase==Phase::granted){check(used_);--used_;}if(r.phase==Phase::waiting||r.phase==Phase::granted)r.phase=Phase::cancelled;}pump();}
    // Test-only handshake, no polling; call only while a pending waiter is expected.
    void await_park(Ticket t){std::unique_lock<std::mutex> l(mu_);check(valid(t));observer_.wait(l,[&]{return r_[t.p].parked;});}
    unsigned used(){std::lock_guard<std::mutex> l(mu_);return used_;}
};
int main(){using R=Gate::Result;constexpr unsigned rounds=256;
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a,b,c,again;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));
        check(g.take(a)==R::granted&&g.take(b)==R::granted&&g.finish(a)); // grant before park
        check(g.take(c)==R::granted&&g.take(c)==R::invalid&&g.finish(c)&&g.finish(b));
        check(g.request(0,again)&&!g.cancel(a)&&g.cancel(again)&&g.take(again)==R::cancelled&&g.used()==0);}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a,b,c;check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));
        check(g.take(a)==R::granted&&g.take(b)==R::granted);R result=R::invalid;
        std::thread waiter([&]{result=g.take(c);});g.await_park(c);check(g.finish(a));waiter.join();
        check(result==R::granted&&g.finish(b)&&g.finish(c)&&g.used()==0);}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a,b,c;check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));
        check(g.take(a)==R::granted&&g.take(b)==R::granted);R result=R::invalid;
        std::thread waiter([&]{result=g.take(c);});g.await_park(c);
        if(i%2)check(g.cancel(c));else g.close();waiter.join();
        check(result==R::cancelled&&g.used()==2&&g.finish(a)&&g.finish(b)&&g.used()==0);}
    std::cout<<"WAKE_PASS early="<<rounds<<" parked_grant="<<rounds<<" parked_cancel_close="<<rounds<<'\n';
}
