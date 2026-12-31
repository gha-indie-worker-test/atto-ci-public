#include "oreslang/runtime/ActorSpawnReservation.hpp"
#include <iostream>
#include <string>
using Gate = oreslang::spawn_reservation::Reservation;
int main() {
    const Gate::Charge cost{1,2,3,4};
    // Begin after successful initialization. Enumerate every six-event history.
    for (unsigned word=0; word<4096; ++word) {
        Gate g(cost);
        auto p=g.reserve(cost,1);
        if (!g.complete_init(g.begin_init(p),true)) return 1;
        std::optional<Gate::ReceiveTicket> lease;
        for (unsigned k=0; k<6; ++k) {
            std::string result="ok";
            try {
                switch ((word>>(2*k))&3) {
                case 0: {
                    auto next=g.try_enter_receive_checked(p);
                    if (next) lease=next; else result="closed";
                    break;
                }
                case 1: if (!lease) result="none"; else g.finish_receive(*lease); break;
                case 2: g.retire(p); break;
                case 3: g.release_after_quiescence(p); break;
                }
            } catch (const std::logic_error& e) { result=e.what(); }
            std::cout << result;
            auto u=g.usage();
            std::cout << ',' << u.heap << ',' << u.stacks << ',' << u.mailbox_bytes << ',' << u.messages;
            std::cout << '\n';
        }
    }
}
