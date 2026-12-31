// Narrow executable demo grammar only. No production parser or ownership claims.
#include "../src/main/cpp/oreslang/DirectPair.hpp"
#include <iostream>
#include <sstream>
#include <vector>
#include <cctype>

namespace {
struct Reader {
    std::vector<std::string> words;
    size_t pos = 0;
    explicit Reader(const std::string& s) {
        for (size_t i=0; i<s.size();) {
            unsigned char c=s[i];
            if (s.compare(i,2,"//")==0) {
                while (i<s.size() && s[i]!='\n') ++i;
            } else if (std::isspace(c)) ++i;
            else if (std::isalpha(c) || c=='_') {
                size_t start=i++;
                while (i<s.size() && (std::isalnum((unsigned char)s[i]) || s[i]=='_')) ++i;
                words.emplace_back(s.substr(start,i-start));
            } else words.emplace_back(s.substr(i++,1));
        }
    }
    bool eat(const std::string& s) {
        if (pos==words.size() || words[pos]!=s) return false;
        ++pos;
        return true;
    }
    void need(const std::string& s) {
        if (!eat(s)) throw std::invalid_argument("expected "+s);
    }
    void emit(std::ostream& ir, atto::direct_pair::Target target, char field) {
        need("fnc");
        std::string name="read_";
        name+=field;
        need(name); need("(");
        unsigned count=0;
        while (eat("u64")) {
            if (count>=9) throw std::invalid_argument("unsupported prefix");
            need(std::string(1,char('a'+count++))); need(",");
        }
        need("byval"); need("Point"); need("p"); need(")"); need(":"); need("u64");
        need("{"); need("return"); need("p"); need("."); need(std::string(1,field)); need(";"); need("}");
        if (count!=(field=='x'?0u:5u)) throw std::invalid_argument("caller signature mismatch");
        auto plan=atto::direct_pair::Plan::classify(target,count);
        ir<<"define i64 @"<<name<<"("<<plan.operands(true)<<") {\n";
        if (plan.stack()) {
            ir<<" %addr = getelementptr %Pair, ptr %p, i32 0, i32 "<<(field=='y')<<"\n"
              <<" %"<<field<<" = load i64, ptr %addr, align 8\n";
        }
        ir<<" ret i64 %"<<field<<"\n}\n";
    }
};
}
int main(int argc,char** argv) {
    try {
        using atto::direct_pair::Target;
        if (argc!=2) throw std::invalid_argument("expected target");
        std::string target=argv[1];
        auto abi=target=="sysv64"?Target::sysv64:target=="ms64"?Target::ms64:Target::unknown;
        std::string input;
        char c;
        while (std::cin.get(c)) {
            if (input.size()>=4096) throw std::invalid_argument("fixture too large");
            input+=c;
        }
        if (!std::cin.eof()) throw std::invalid_argument("input error");
        Reader r(input);
        std::ostringstream ir;
        ir<<"target triple = \"x86_64-unknown-linux-gnu\"\n%Pair = type {i64,i64}\n";
        r.emit(ir,abi,'x');
        r.emit(ir,abi,'y');
        if (r.pos!=r.words.size()) throw std::invalid_argument("trailing tokens");
        std::cout<<ir.str();
    } catch(const std::invalid_argument& e) {
        std::cerr<<"byval demo: "<<e.what()<<"\n";
        return 2;
    }
}
