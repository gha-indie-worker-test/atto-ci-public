#include <array>
#include <barrier>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>
void check(bool b){if(!b)std::abort();}
class Queue {
    enum Phase {idle,waiting,queued,active,revoked,done,cancelled};
    struct List {std::array<unsigned,4> a{};unsigned n=0;
        void push(unsigned i){check(n<a.size());a[n++]=i;}
        unsigned pop(){check(n);unsigned i=a[0];erase(i);return i;}
        void erase(unsigned i){unsigned j=0;while(j<n&&a[j]!=i)++j;check(j<n);for(;j+1<n;++j)a[j]=a[j+1];--n;}
    };
    std::mutex mu;std::array<Phase,4> p{};List wait,q;int running=-1;bool closed=false;
    unsigned serial=0,last=0;std::array<unsigned,4> seq{};
    void audit(){unsigned w=0,b=0,a=0;for(auto x:p){w+=x==waiting;b+=x==queued;a+=x==active||x==revoked;}check(w==wait.n&&b==q.n&&a==unsigned(running>=0)&&q.n<=2);for(unsigned i=0;i<wait.n;++i){check(p[wait.a[i]]==waiting);if(i)check(seq[wait.a[i-1]]<seq[wait.a[i]]);}for(unsigned i=0;i<q.n;++i){check(p[q.a[i]]==queued);if(i)check(seq[q.a[i-1]]<seq[q.a[i]]);}if(wait.n&&q.n)check(seq[q.a[q.n-1]]<seq[wait.a[0]]);if(running>=0)check(p[unsigned(running)]==active||p[unsigned(running)]==revoked);if(closed)check(!wait.n&&!q.n&&(running<0||p[unsigned(running)]==revoked));}
    void promote(){while(!closed&&q.n<2&&wait.n){unsigned i=wait.pop();p[i]=queued;q.push(i);}}
public:
    bool submit(unsigned i){std::lock_guard l(mu);if(i>=4||closed||p[i]!=idle)return false;seq[i]=++serial;p[i]=waiting;wait.push(i);promote();audit();return true;}
    bool cancel(unsigned i){std::lock_guard l(mu);if(i>=4)return false;if(p[i]==waiting){wait.erase(i);p[i]=cancelled;}else if(p[i]==queued){q.erase(i);p[i]=cancelled;}else if(p[i]==active)p[i]=revoked;else return false;promote();audit();return true;}
    int take(){std::lock_guard l(mu);if(closed||running>=0||!q.n)return -1;unsigned i=q.pop();check(seq[i]>last);last=seq[i];p[i]=active;running=int(i);promote();audit();return running;}
    bool finish(unsigned i){std::lock_guard l(mu);if(i>=4||running!=int(i))return false;p[i]=p[i]==revoked?cancelled:done;running=-1;audit();return true;}
    void close(){std::lock_guard l(mu);closed=true;while(wait.n)p[wait.pop()]=cancelled;while(q.n)p[q.pop()]=cancelled;if(running>=0)p[unsigned(running)]=revoked;audit();}
    bool drained(){std::lock_guard l(mu);return closed&&running<0&&!wait.n&&!q.n;}
};
int main(){
    {Queue q;for(unsigned i=0;i<4;++i)check(q.submit(i));check(q.take()==0);check(q.cancel(3));check(q.finish(0));check(q.take()==1);check(q.finish(1));check(q.take()==2);q.close();check(!q.drained());check(q.finish(2)&&q.drained());check(!q.submit(3));}
    constexpr unsigned rounds=2000;unsigned active=0;
    for(unsigned n=0;n<rounds;++n){Queue q;for(unsigned i=0;i<4;++i)check(q.submit(i));std::barrier gate(3);int taken=-1;
        std::jthread consumer([&]{gate.arrive_and_wait();taken=q.take();});
        std::jthread canceller([&]{gate.arrive_and_wait();q.cancel(n%4);});
        gate.arrive_and_wait();q.close();consumer.join();canceller.join();
        check(!q.submit(0)&&q.take()==-1);if(taken>=0){++active;check(!q.drained());check(q.finish(unsigned(taken)));check(!q.finish(unsigned(taken)));}check(q.drained());
    }
    std::cout<<"rounds="<<rounds<<" active_on_close="<<active<<" drained="<<rounds<<"\n";
}
