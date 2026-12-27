#include "local_scalar_queue.hpp"
#include <array>
#include <deque>
#include <iostream>
#include <random>
#include <type_traits>
using namespace atto::queue_reference;
static_assert(!std::is_copy_constructible_v<Queue>);
static_assert(!std::is_move_constructible_v<Queue>);
static void require(bool yes) { if (!yes) throw std::runtime_error("oracle divergence"); }
struct Model {
    Kind kind;
    std::size_t cap;
    std::deque<Value> items;
    bool closed = false;
};
// Model ticket identity is an index into an independent ticket table, not a pointer.
struct Token { int owner; int phase; }; // issued=0, cancelled=1, settled=2
static Value sample(unsigned kind, unsigned x) {
    switch(kind) {
    case 0: return std::int64_t(x % 5) - 2;
    case 1: return bool(x % 2);
    default: return std::array<std::string, 4>{"", "first", "second", "third"}[x % 4];
    }
}
int main() {
    std::mt19937 rng(261210);
    std::size_t checks=0, histories=0;
    for (unsigned kind=0;kind<3;++kind) for (std::size_t cap=1;cap<=2;++cap)
      for (unsigned code=0;code<20736+1024;++code) {
        const Kind k=static_cast<Kind>(kind);
        Queue a(k,cap), b(k,cap); std::array<Queue*,2> q{&a,&b};
        std::array<Model,2> m{{{k,cap,{},false},{k,cap,{},false}}};
        std::array<Queue::Ticket,4> tickets{};
        std::array<int,4> indexes{-1,-1,-1,-1}; std::vector<Token> model_tickets;
        unsigned cursor=code; const unsigned depth=code<20736?4:32;
        for(unsigned step=0;step<depth;++step) {
            const unsigned op=code<20736?cursor%12:rng()%12; cursor/=12;
            const unsigned owner=op%2; const unsigned slot=code<20736?step%4:rng()%4;
            auto& mq=m[owner]; auto& queue=*q[owner];
            Token* t=indexes[slot]<0?nullptr:&model_tickets[static_cast<std::size_t>(indexes[slot])];
            const unsigned vkind=(op==10||op==11)?(kind+1)%3:kind;
            Value v=sample(vkind,code+step); Result expected{Status::empty,std::nullopt};
            switch(op/2) {
            case 0: { auto got=queue.issue(); require(got.has_value()==!mq.closed);
                if(got){indexes[slot]=static_cast<int>(model_tickets.size());model_tickets.push_back({static_cast<int>(owner),0});tickets[slot]=*got;} break; }
            case 1: { bool want=t&&t->phase==0;if(want)t->phase=1;require(tickets[slot].cancel()==want);break; }
            case 2: case 5: {
                expected.value=v;
                if(v.index()!=kind) expected.status=Status::wrong_type;
                else if(!t||t->owner!=static_cast<int>(owner)) expected.status=Status::wrong_queue;
                else if(mq.closed){expected.status=Status::stale_ticket;if(t->phase==0)t->phase=2;}
                else if(t->phase==1) expected.status=Status::cancelled;
                else if(t->phase==2) expected.status=Status::ticket_used;
                else {t->phase=2;if(mq.items.size()==cap)expected.status=Status::full;
                    else {mq.items.push_back(v);expected={Status::admitted,std::nullopt};}}
                auto actual=queue.push(v,tickets[slot]);require(actual.status==expected.status&&actual.value==expected.value);break; }
            case 3: { if(mq.items.empty()) expected.status=mq.closed?Status::closed_drained:Status::empty;
                else {expected={Status::value,mq.items.front()};mq.items.pop_front();}
                auto actual=queue.pop();require(actual.status==expected.status&&actual.value==expected.value);break; }
            case 4: {require(queue.close()==!mq.closed);mq.closed=true;break;}
            default: throw std::logic_error("op");
            }
            for(unsigned i=0;i<2;++i)require(q[i]->size()==m[i].items.size()&&q[i]->closed()==m[i].closed);
            for(unsigned j=0;j<4;++j)require(tickets[j].settled()==(indexes[j]>=0&&model_tickets[static_cast<std::size_t>(indexes[j])].phase!=0));
            ++checks;
        }
        ++histories;
      }
    // Focused controls force the identity, tag, FIFO and settlement paths independently.
    Queue a(Kind::string,2), b(Kind::string,2);auto foreign=*b.issue();
    require(a.push(std::string("x"),foreign).status==Status::wrong_queue&&!foreign.settled());
    auto t=*a.issue();require(a.push(true,t).status==Status::wrong_type&&!t.settled());
    require(a.push(std::string("first"),t).status==Status::admitted&&t.settled());
    auto t2=*a.issue();require(a.push(std::string("second"),t2).status==Status::admitted);
    auto t3=*a.issue();require(a.push(std::string("third"),t3).status==Status::full&&t3.settled());
    require(a.pop().value==Value(std::string("first")));require(a.push(std::string("third"),t3).status==Status::ticket_used);
    require(a.push(std::string("third"),*a.issue()).status==Status::admitted);require(a.close());
    require(a.pop().value==Value(std::string("second")));require(a.pop().value==Value(std::string("third")));
    require(a.pop().status==Status::closed_drained);
    std::cout << histories << " histories; " << checks << " transition comparisons; focused controls passed\n";
}
