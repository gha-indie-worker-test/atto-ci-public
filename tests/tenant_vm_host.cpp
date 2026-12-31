// Two tenants in one process, each running AttoAssembly compiled by the Cranelift backend inside
// the real TenantVm runtime from atto-source.llvm. The attacker's actors run in parallel and try
// every offset that could reach a sibling, the victim or the host.
#include "tenant_vm_support.hpp"
#include <atomic>
#include <thread>
enum : std::uint32_t { kCounter, kPeek, kPoke };

int main() {
    TenantVmHost host;
    const VmHandle victim = open(host, "victim"), attacker = open(host, "attacker");

    // State persists between turns and is private to each actor, within and across tenants.
    const VmActor count = spawn(host, victim, kCounter), sibling = spawn(host, victim, kCounter);
    const VmActor foreign = spawn(host, attacker, kCounter);
    CHECK(reply(call(host, count, 40)) == 40);
    CHECK(reply(call(host, count, 2)) == 42);
    CHECK(reply(call(host, sibling, 7)) == 7);
    CHECK(reply(call(host, foreign, 5)) == 5);
    CHECK(host.call(count, {1, 2, 3}).get().guest_code == -4);
    CHECK(host.call(count, {}).get().guest_code == -4);

    // Offsets around the limit, the neighbouring regions, sign and wraparound edges.
    std::vector<std::uint32_t> hostile {253, 254, 255, 256, 259, 260, 271, 272, 276, 336, 340, 512, 4096, 65536, 1u << 20,
        0x7ffffffc, 0x7fffffff, 0x80000000, 0xfffffff0, 0xfffffffc, 0xffffffff};
    for (std::uint32_t o = 257; o < 4096; o += 61) hostile.push_back(o);

    std::atomic<std::uint64_t> denied {0}, turns {0};
    std::vector<std::thread> threads;
    for (int t = 0; t < 4; ++t) threads.emplace_back([&, t] {
        const VmActor peek = spawn(host, attacker, kPeek), poke = spawn(host, attacker, kPoke);
        for (int round = 0; round < 40; ++round) {
            for (const auto offset : hostile) {
                // One call in flight on each actor, so the two can run at the same time.
                auto read = host.call(peek, word(offset)), write = host.call(poke, word(offset));
                for (auto* f : {&read, &write}) {
                    const auto r = f->get();
                    CHECK(r.status == Status::GuestError); CHECK(r.guest_code == -3);
                    denied.fetch_add(1);
                }
            }
            CHECK(reply(call(host, poke, 252)) == 0); // the last legal offset still works
            CHECK(reply(call(host, peek, 0)) == 0);
        }
    });
    std::thread honest([&] {
        for (int i = 0; i < 4000; ++i) { CHECK(reply(call(host, count, 1)) == 43u + i); turns.fetch_add(1); }
    });
    for (auto& t : threads) t.join();
    honest.join();
    CHECK(denied == 4u * 40u * 2u * hostile.size());
    CHECK(reply(call(host, sibling, 0)) == 7);
    CHECK(reply(call(host, foreign, 0)) == 5);
    CHECK(host.snapshot(attacker).phase == Phase::Running); // refused accesses are traps, not faults
    CHECK(host.stats().wild_accesses == 0);
    CHECK(host.stats().traps_contained == 0);

    // Killing one tenant revokes its handles and leaves the other running with its state.
    CHECK(host.kill(attacker) == Status::Ok);
    CHECK(host.wait_closed(attacker).reason == FailReason::HostKill);
    CHECK(call(host, foreign, 1).status != Status::Ok);
    CHECK(reply(call(host, count, 0)) == 4042);
    const VmHandle again = open(host, "attacker");
    CHECK(call(host, foreign, 1).status != Status::Ok); // an old handle does not reach the new incarnation
    CHECK(reply(call(host, spawn(host, again, kCounter), 3)) == 3); // and memory starts clean
    std::printf("PASS: %llu hostile accesses refused while a neighbour ran %llu turns\n",
        static_cast<unsigned long long>(denied.load()), static_cast<unsigned long long>(turns.load()));
}
