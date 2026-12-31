// AttoAssembly v4 in one process: larger memory, loops, spawn, send and stop, and tenants that
// never finish a turn while a neighbour keeps working.
#include "tenant_vm_support.hpp"
#include <atomic>
#include <chrono>
#include <thread>
enum : std::uint32_t { kLeaf, kChild, kFanOut, kSum, kDriver, kPeek, kPoke, kSpin };
using Clock = std::chrono::steady_clock;

static void settle(TenantVmHost& host, const VmHandle& vm, std::size_t live) {
    const auto end = Clock::now() + std::chrono::seconds(20);
    while (host.snapshot(vm).live_actors != live || host.snapshot(vm).inflight != 0) {
        if (Clock::now() > end) { std::printf("FAIL: %zu live actors, expected %zu\n", host.snapshot(vm).live_actors, live); std::fflush(stdout); std::_Exit(1); }
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
}

int main() {
    TenantVmHost host;
    const VmHandle victim = open(host, "victim");
    const VmActor sum = spawn(host, victim, kSum);
    CHECK(reply(call(host, sum, 0)) == 0);
    CHECK(reply(call(host, sum, 10)) == 55);
    CHECK(reply(call(host, sum, 100000)) == 705082704u); // 5000050000 mod 2^32

    // The parent starts four children and sends each its input. A child starts one more actor
    // only when it receives 42, so the count shows that the value arrived.
    for (const auto& [id, input, live] : {std::tuple{"tree-41", 41u, 5u}, std::tuple{"tree-42", 42u, 9u}}) {
        const VmHandle tree = open(host, id);
        CHECK(reply(call(host, spawn(host, tree, kFanOut), input)) == 8); // 4 spawns + 4 sends accepted
        settle(host, tree, live);
        CHECK(host.snapshot(tree).actor_restarts == 0);
    }

    // Slots persist between turns, belong to one actor, and cannot name anything else.
    const VmHandle attacker = open(host, "attacker");
    const VmActor driver = spawn(host, attacker, kDriver), other = spawn(host, attacker, kDriver);
    CHECK(reply(call(host, driver, 1)) == 0); // send to an empty slot
    CHECK(reply(call(host, driver, 2)) == 0); // stop an empty slot
    CHECK(reply(call(host, driver, 0)) == 1); // spawn into slot 0
    settle(host, attacker, 3);
    CHECK(reply(call(host, driver, 1)) == 1);
    CHECK(reply(call(host, other, 1)) == 0);  // a sibling has its own empty table
    CHECK(reply(call(host, other, 2)) == 0);
    for (std::uint32_t slot = 1; slot < 16; ++slot) CHECK(reply(call(host, driver, slot + 2)) == 0);
    for (const std::uint32_t slot : {16u, 17u, 31u, 32u, 255u, 256u, 65536u, 0x7fffffffu, 0x80000000u, 0xfffffff0u, 0xfffffffdu}) {
        const auto r = call(host, driver, slot + 2);
        CHECK(r.status == Status::GuestError); CHECK(r.guest_code == -7);
    }
    CHECK(reply(call(host, driver, 2)) == 1); // stop slot 0
    settle(host, attacker, 2);
    CHECK(reply(call(host, driver, 1)) == 0); // its reference is dead

    // 64 KiB of memory has the same edges as 256 bytes.
    const VmActor peek = spawn(host, attacker, kPeek), poke = spawn(host, attacker, kPoke);
    CHECK(reply(call(host, poke, 65532)) == 0);
    CHECK(reply(call(host, peek, 65532)) == 0);
    for (const std::uint32_t offset : {65533u, 65534u, 65535u, 65536u, 65552u, 1u << 20, 0x7fffffffu, 0x80000000u, 0xfffffffcu, 0xffffffffu})
        for (const auto& actor : {peek, poke}) {
            const auto r = call(host, actor, offset);
            CHECK(r.status == Status::GuestError); CHECK(r.guest_code == -3);
        }
    CHECK(host.stats().wild_accesses == 0);

    // A spinning turn is ended at its deadline and only that actor restarts.
    VmLimits quick; quick.turn_deadline_ms = 50;
    const VmHandle spinner = open(host, "spinner", quick);
    const VmActor calm = spawn(host, spinner, kLeaf);
    CHECK(reply(call(host, calm, 40)) == 40);
    const auto ended = call(host, spawn(host, spinner, kSpin), 0);
    CHECK(ended.status == Status::ActorRestarted); CHECK(ended.failure == FailReason::TurnDeadline);
    CHECK(reply(call(host, calm, 2)) == 42);

    // Two tenants spin on every carrier they may hold. The victim still gets its turns, and
    // killing a tenant mid-loop works.
    VmLimits slow; slow.turn_deadline_ms = 60000;
    std::vector<VmHandle> loud;
    std::vector<std::future<TurnResult>> stuck;
    for (const char* id : {"loud-a", "loud-b"}) {
        loud.push_back(open(host, id, slow));
        for (int i = 0; i < 3; ++i) stuck.push_back(host.call(spawn(host, loud.back(), kSpin), word(0)));
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(200));
    for (auto& f : stuck) CHECK(f.wait_for(std::chrono::seconds(0)) == std::future_status::timeout);
    int turns = 0;
    for (; turns < 2000; ++turns) CHECK(reply(call(host, sum, 100)) == 5050);
    const auto before = Clock::now();
    for (const auto& vm : loud) CHECK(host.kill(vm) == Status::Ok);
    for (const auto& vm : loud) CHECK(host.wait_closed(vm).reason == FailReason::HostKill);
    const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - before).count();
    CHECK(ms < 10000);
    for (auto& f : stuck) CHECK(f.get().status != Status::Ok);
    CHECK(reply(call(host, sum, 10)) == 55);
    CHECK(host.stats().wild_accesses == 0);
    std::printf("PASS: v4 loops, actors and memory; %d neighbour turns beside 6 spinning turns, both tenants killed in %lld ms\n",
        turns, static_cast<long long>(ms));
}
