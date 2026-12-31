// HOST_ONLY: bounded contract adapter, not Atto runtime or guest evidence.
#include <array>
#include <iostream>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

static std::vector<std::string> split(const std::string& s, char delim) {
    std::vector<std::string> fields;
    std::istringstream input(s);
    for (std::string field; std::getline(input, field, delim);) fields.push_back(field);
    return fields;
}
struct Slot { int id, epoch; std::string phase; bool quiet; };
struct State {
    int epoch, next;
    std::array<std::optional<Slot>, 2> slots{};
    std::string completed;
    explicit State(const std::vector<std::string>& f)
        : epoch(std::stoi(f.at(0))), next(std::stoi(f.at(1))), completed(f.at(4)) {
        for (std::size_t i=0; i<slots.size(); ++i) {
            if (f.at(2+i)=="-") continue;
            auto p=split(f.at(2+i), ',');
            if (p.size()!=4) throw std::runtime_error("invalid slot");
            slots[i]=Slot{std::stoi(p[0]),std::stoi(p[1]),p[2],p[3]=="1"};
        }
    }
    std::string snapshot() const {
        std::string out=std::to_string(epoch)+"\t"+std::to_string(next);
        for (const auto& p: slots) {
            out+='\t';
            if (!p) out+='-';
            else out+=std::to_string(p->id)+","+std::to_string(p->epoch)+","+p->phase+","+(p->quiet?"1":"0");
        }
        return out+"\t"+completed;
    }
    std::string apply(const std::string& op, std::size_t i, int id, const std::string& mutant) {
        if (op=="restart") { if (epoch==1) return "epoch_exhausted"; ++epoch; return "ok"; }
        auto& p=slots.at(i);
        if (op=="admit") {
            if (p) return "occupied";
            if (next>3) return "identity_exhausted";
            p=Slot{next++,epoch,"live",false}; return "ok";
        }
        if (!p) return "empty";
        if (p->id!=id && mutant!="wrong_id") return "stale_identity";
        if (op=="settle") {
            if (p->phase!="live") return "terminal";
            if (p->epoch!=epoch && mutant!="stale_epoch") return "stale_epoch";
            p->phase="settled";
            completed=(completed=="-"?"":completed+",")+std::to_string(p->id);
        } else if (op=="cancel") {
            if (p->phase!="live") return "terminal";
            p->phase="cancelled";
        } else if (op=="quiesce") {
            if (p->quiet) return "already_quiet";
            if (p->phase=="live" && p->epoch==epoch) return "still_live";
            p->quiet=true;
        } else if (op=="retire") {
            if (!p->quiet && mutant!="retire_without_ack") return "not_quiet";
            p.reset();
        } else throw std::runtime_error("unknown operation");
        return "ok";
    }
};
int main(int argc, char** argv) {
    const std::string mutant=argc>1?argv[1]:"";
    for (std::string line; std::getline(std::cin,line);) {
        auto f=split(line,'\t');
        if (f.size()!=8) throw std::runtime_error("invalid row");
        State s(f);
        const auto result=s.apply(f[5],std::stoul(f[6]),std::stoi(f[7]),mutant);
        std::cout<<result<<'\t'<<s.snapshot()<<'\n';
    }
}
