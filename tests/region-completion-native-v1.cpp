// HOST_ONLY independent native oracle. No guest or GPU qualification.
#include <array>
#include <iostream>
#include <string>
#include <string_view>
#include <stdexcept>

struct Slot {
    enum class Task { unused, live, cancelled, joined } task = Task::unused;
    enum class Message { unused, escrow, external, released } msg = Message::unused;
    bool owner = true, finalized = false;
};
struct Region {
    std::array<Slot, 2> slots{};
    bool closed = false, reset = false;
    bool apply(std::string_view event) {
        if (event == "close") {
            if (closed || reset) return false;
            return closed = true;
        }
        if (event == "reset") {
            if (!closed || reset || !slots[0].finalized || !slots[1].finalized) return false;
            return reset = true;
        }
        const auto colon = event.find(':');
        if (colon == std::string_view::npos || colon + 2 != event.size() ||
            (event.back() != '0' && event.back() != '1')) throw std::runtime_error("invalid event");
        auto& s = slots.at(static_cast<unsigned>(event.back() - '0'));
        const auto op = event.substr(0, colon);
        using T = Slot::Task; using M = Slot::Message;
        if (reset) return false;
        if (op == "task" && !closed && s.owner && s.task == T::unused) { s.task = T::live; return true; }
        if (op == "cancel" && s.task == T::live) { s.task = T::cancelled; return true; }
        if (op == "join" && (s.task == T::live || s.task == T::cancelled)) { s.task = T::joined; return true; }
        if (op == "reserve" && !closed && s.owner && s.msg == M::unused) { s.msg = M::escrow; return true; }
        if (op == "publish" && s.msg == M::escrow) { s.msg = M::external; return true; }
        if (op == "abort" && s.msg == M::escrow) { s.msg = M::released; return true; }
        if (op == "release" && s.msg == M::external) { s.msg = M::released; return true; }
        if (op == "retire" && s.owner) { s.owner = false; return true; }
        if (op == "finalize" && !s.owner && !s.finalized &&
            (s.task == T::unused || s.task == T::joined) &&
            (s.msg == M::unused || s.msg == M::released)) return s.finalized = true;
        return false;
    }
};
int main() {
    Region r;
    std::string e;
    while (std::cin >> e) {
        if (e == "case") { r = Region{}; continue; }
        std::cout << (r.apply(e) ? '1' : '0') << '\n';
    }
    if (!std::cin.eof()) return 2;
}
