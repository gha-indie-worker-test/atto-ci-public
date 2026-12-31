#include "runtime/actor_spawn_quota_gate.hpp"
#include <iostream>
#include <string>
using Gate = oresforge::runtime::ActorSpawnQuotaGate<1, 1>;
int main() {
    const Gate::Charge cost{1,2,3,4};
    // Begin after successful initialization. Enumerate every six-event history.
    for (unsigned word=0; word<4096; ++word) {
        Gate g(cost);
        auto p=g.reserve(cost);
        if (!g.complete_init(g.begin_init(p),true)) return 1;
        std::optional<Gate::ReceiveLease> lease;
        for (unsigned k=0; k<6; ++k) {
            std::string result="ok";
            try {
                switch ((word>>(2*k))&3) {
                case 0: {
                    auto next=g.try_enter_receive(p);
                    if (next) lease=next; else result="closed";
                    break;
                }
                case 1: if (lease) g.finish_receive(*lease); else result="none"; break;
                case 2: g.retire(p); break;
                case 3: g.release_after_quiescence(p); break;
                }
            } catch (const std::logic_error& e) { result=e.what(); }
            std::cout << result;
            for (auto n:g.usage()) std::cout << ',' << n;
            std::cout << '\n';
        }
    }
}
