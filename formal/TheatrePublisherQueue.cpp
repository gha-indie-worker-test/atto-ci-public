// Host-only bounded FIFO: queued cancellation refunds capacity; active cancellation awaits finish.
#include <array>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>
void check(bool b){if(!b)std::abort();}
class Queue {
    enum Phase {idle,queued,active,revoked,done,cancelled};
    struct Slot {Phase phase=idle;std::uint64_t epoch=0,seq=0;};
    std::mutex mu;std::condition_variable cv;std::array<Slot,3> slots{};
    std::array<unsigned,2> fifo{};unsigned count=0;int running=-1;bool stopped=false;
    std::uint64_t sequence=0,last_taken=0,submitted=0,taken=0,queued_cancel=0,active_cancel=0,finished=0;
    void audit(){unsigned q=0,a=0;for(auto s:slots){q+=s.phase==queued;a+=s.phase==active||s.phase==revoked;}check(q==count&&a==unsigned(running>=0)&&count<=2);for(unsigned i=0;i<count;i++){check(slots[fifo[i]].phase==queued);if(i)check(slots[fifo[i-1]].seq<slots[fifo[i]].seq);}if(running>=0)check(slots[unsigned(running)].phase==active||slots[unsigned(running)].phase==revoked);}
public:
    struct Ticket {unsigned owner;std::uint64_t epoch;};
    Ticket submit(unsigned i){std::unique_lock l(mu);cv.wait(l,[&]{return count<2;});auto& s=slots[i];check(s.phase==idle&&!stopped);check(s.epoch<UINT64_MAX&&sequence<UINT64_MAX);++s.epoch;s.seq=++sequence;s.phase=queued;fifo[count++]=i;++submitted;audit();cv.notify_all();return {i,s.epoch};}
    bool cancel(Ticket t){std::lock_guard l(mu);if(t.owner>=slots.size())return false;auto& s=slots[t.owner];if(s.epoch!=t.epoch)return false;
        if(s.phase==queued){unsigned i=0;while(i<count&&fifo[i]!=t.owner)++i;check(i<count);for(;i+1<count;i++)fifo[i]=fifo[i+1];--count;s.phase=cancelled;++queued_cancel;}
        else if(s.phase==active)s.phase=revoked;else return false;
        audit();cv.notify_all();return true;
    }
    bool take(Ticket& t){std::unique_lock l(mu);cv.wait(l,[&]{return count||stopped;});if(!count)return false;check(running==-1);unsigned i=fifo[0];for(unsigned j=1;j<count;j++)fifo[j-1]=fifo[j];--count;auto& s=slots[i];check(s.seq>last_taken);last_taken=s.seq;s.phase=active;running=int(i);t={i,s.epoch};++taken;audit();cv.notify_all();return true;}
    void finish(Ticket t){std::lock_guard l(mu);check(running==int(t.owner));auto& s=slots[t.owner];check(s.epoch==t.epoch&&(s.phase==active||s.phase==revoked));if(s.phase==revoked){s.phase=cancelled;++active_cancel;}else{s.phase=done;++finished;}running=-1;audit();cv.notify_all();}
    void wait(Ticket t){std::unique_lock l(mu);auto& s=slots[t.owner];check(s.epoch==t.epoch);cv.wait(l,[&]{return s.phase==done||s.phase==cancelled;});s.phase=idle;audit();}
    void stop(){std::lock_guard l(mu);check(!count&&running==-1);for(auto s:slots)check(s.phase==idle);stopped=true;cv.notify_all();}
    void receipt(){std::lock_guard l(mu);check(submitted==queued_cancel+active_cancel+finished&&taken==active_cancel+finished);std::cout<<"submitted="<<submitted<<" taken="<<taken<<" queued_cancel="<<queued_cancel<<" active_cancel="<<active_cancel<<" finished="<<finished<<'\n';}
};
int main(){Queue q;constexpr unsigned rounds=2000;std::jthread consumer([&]{Queue::Ticket t{};while(q.take(t)){std::this_thread::yield();q.finish(t);}});std::array<std::jthread,3> publishers;
 for(unsigned i=0;i<3;i++)publishers[i]=std::jthread([&,i]{Queue::Ticket old{};for(unsigned n=0;n<rounds;n++){auto t=q.submit(i);if(n)check(!q.cancel(old));if((n+i)%2==0)q.cancel(t);q.wait(t);check(!q.cancel(t));old=t;}});
 for(auto& p:publishers){p.join();}q.stop();consumer.join();q.receipt();
}
