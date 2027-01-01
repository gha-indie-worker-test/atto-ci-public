// Runs the bank account on the actor runtime for event_sourced_service_v1.test.mjs.
//   host check DIRECTORY             runs all checks and prints one line for each
//   host run DATABASE EPOCH ACTORS   deposits into every account until it is killed, and prints
//                                    "open|ack|lost ACCOUNT VERSION BALANCE"
#include "EventSourcedServiceV1.hpp"

#include <unistd.h>

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <thread>

using namespace atto::event_sourced_v1;
extern "C" const Program atto_event_sourced_program_v1;
#define CHECK(x) do { if (!(x)) { std::fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #x); std::abort(); } } while (0)

static Bytes open_account(const std::string& owner) { Bytes out; put32(out, 1); put_prefixed(out, owner); return out; }
static Bytes amount(std::uint32_t which, std::int64_t cents) { Bytes out; put32(out, which); put64(out, static_cast<std::uint64_t>(cents)); return out; }
static Bytes deposit(std::int64_t cents) { return amount(2, cents); }
static Bytes withdraw(std::int64_t cents) { return amount(3, cents); }
/// The balance is the first field of the stored state.
static std::int64_t balance(const Bytes& state) {
    std::uint64_t out = 0;
    for (std::size_t i = 0; i < 8; ++i) out = out << 8 | state.at(i);
    return static_cast<std::int64_t>(out);
}

/// Holds the disk just before a command with this operation ID is written.
struct Gate {
    std::mutex lock;
    std::condition_variable changed;
    std::string hold;
    bool held = false;
    std::thread::id storage;

    void probe(const char* when, const std::string& operation) {
        std::unique_lock<std::mutex> guard(lock);
        storage = std::this_thread::get_id();
        if (operation != hold || std::string(when) != "before-append") return;
        held = true;
        changed.notify_all();
        changed.wait(guard, [&] { return hold.empty(); });
        held = false;
    }
    void close(const std::string& operation) { std::lock_guard<std::mutex> guard(lock); hold = operation; }
    void wait_held() { std::unique_lock<std::mutex> guard(lock); changed.wait(guard, [&] { return held; }); }
    void release() { std::lock_guard<std::mutex> guard(lock); hold.clear(); changed.notify_all(); }
};

/// One reply or start that the main thread waits for.
template <class T> struct Waiting {
    std::mutex lock;
    std::condition_variable changed;
    std::vector<T> got;
    void put(T value) { std::lock_guard<std::mutex> guard(lock); got.push_back(std::move(value)); changed.notify_all(); }
    std::size_t count() { std::lock_guard<std::mutex> guard(lock); return got.size(); }
    const std::vector<T>& wait(std::size_t n) { std::unique_lock<std::mutex> guard(lock); changed.wait(guard, [&] { return got.size() >= n; }); return got; }
};
struct Replies : Waiting<Reply> {
    Service::OnReply callback() { return [this](Reply reply) { put(std::move(reply)); }; }
};
struct Opens : Waiting<Opened> {
    Service::OnOpen callback() { return [this](const Opened& opened) { put(opened); }; }
};

/// A VM with one thread for actors and one for storage. Each extra slot in the actor
/// pool is an ordinary actor that counts its messages.
struct Host {
    static constexpr std::size_t QUEUE = 32;
    Gate gate;
    Store store;
    std::size_t lanes;
    Service service;
    OresNativeVM* vm = nullptr;
    OresNativeActorRef plain{};
    std::atomic<int> pings{0};
    std::thread::id actors;

    Host(const std::string& file, std::size_t count, std::size_t storage_queue = 0)
        : store(file, "tenant-a"), lanes(count), service(store, place(count), [this](const char* when, const std::string& operation) { gate.probe(when, operation); }) {
        OresNativeVMConfig config{};
        OresNativeVMWakeConfig wakes{};
        for (auto& domain : config.domains) {
            domain = {1, 1, 1, [](void*, std::size_t, std::uint64_t) { std::abort(); }, nullptr, nullptr, this};
        }
        config.domains[ORES_NATIVE_VM_SHARED] = {count + 1, QUEUE, 1, [](void* self, std::size_t slot, std::uint64_t payload) {
            static_cast<Host*>(self)->message(slot, payload);
        }, nullptr, nullptr, this};
        config.domains[ORES_NATIVE_VM_TRUSTED_PRIVATE] = {1, storage_queue ? storage_queue : count + 1, 1, [](void* self, std::size_t, std::uint64_t payload) {
            static_cast<Host*>(self)->service.on_storage(payload);
        }, nullptr, nullptr, this};
        wakes.domains[ORES_NATIVE_VM_SHARED] = [](void* self, std::size_t slot, OresNativeWakeTicket ticket, OresNativeWakeOutcome outcome) {
            static_cast<Host*>(self)->service.on_wake(slot, ticket, outcome);
        };
        vm = ores_native_vm_open_with_wakes(&config, &wakes);
        CHECK(vm);
        CHECK(ores_native_vm_configure_retained_cleanup(vm, ORES_NATIVE_VM_SHARED, [](void* self, std::size_t slot, OresNativeRetainedDataTicket) {
            return static_cast<Host*>(self)->service.on_cleanup(slot);
        }));
        try { service.start(vm); } catch (...) {
            ores_native_vm_retire(vm);
            CHECK(ores_native_vm_close(vm));
            throw;
        }
        plain = ores_native_vm_spawn(vm, ORES_NATIVE_VM_SHARED, count);
    }
    ~Host() {
        service.shutdown();
        CHECK(ores_native_vm_stop(vm, ORES_NATIVE_VM_SHARED, plain));
        ores_native_vm_retire(vm);
        CHECK(ores_native_vm_close(vm));
    }
    static Service::Place place(std::size_t count) {
        Service::Place out;
        out.lanes = count;
        return out;
    }
    void message(std::size_t slot, std::uint64_t payload) {
        if (service.owns_lane(slot)) return service.on_message(slot, payload);
        actors = std::this_thread::get_id();
        ++pings;
    }
    ActorId open(const std::string& entity, std::int64_t epoch, Opens& opens) {
        ActorId id;
        CHECK(service.open(atto_event_sourced_program_v1, entity, epoch, opens.callback(), id) == Admission::Accepted);
        return id;
    }
    /// Opens an account and waits until it is ready.
    ActorId ready(const std::string& entity, std::int64_t epoch, Opened* result = nullptr) {
        Opens opens;
        const ActorId id = open(entity, epoch, opens);
        const Opened opened = opens.wait(1)[0];
        CHECK(opened.error.empty());
        if (result) *result = opened;
        return id;
    }
    void submit(ActorId id, const std::string& operation, Bytes command, Replies& replies) {
        CHECK(service.submit(id, operation, std::move(command), replies.callback()) == Admission::Accepted);
    }
    Reply ask(ActorId id, const std::string& operation, Bytes command) {
        Replies replies;
        submit(id, operation, std::move(command), replies);
        return replies.wait(1)[0];
    }
};

static bool is(const Reply& reply, Status status, std::int64_t version, bool duplicate = false) {
    return reply.status == status && reply.version == version && reply.duplicate == duplicate;
}

static void other_actors_run(const std::string& file) {
    Host host(file, 2);
    const ActorId ada = host.ready("ada", 1), bob = host.ready("bob", 1);
    CHECK(is(host.ask(ada, "open", open_account("Ada")), Status::Committed, 1));
    host.gate.close("slow");
    Replies slow, queued;
    host.submit(ada, "slow", deposit(5), slow);
    host.gate.wait_held();
    host.submit(bob, "open", open_account("Bob"), queued);
    // The only actor thread is free while the disk is busy.
    for (int i = 0; i < 1000;) {
        if (ores_native_vm_try_send(host.vm, ORES_NATIVE_VM_SHARED, host.plain, 1) == ORES_NATIVE_SEND_ACCEPTED) ++i;
        else std::this_thread::yield();
    }
    while (host.pings < 1000) std::this_thread::yield();
    CHECK(slow.count() == 0 && queued.count() == 0);
    host.gate.release();
    CHECK(is(slow.wait(1)[0], Status::Committed, 2) && is(queued.wait(1)[0], Status::Committed, 1));
    CHECK(host.actors != host.gate.storage);
    CHECK(ores_native_vm_started_carriers(host.vm, ORES_NATIVE_VM_SHARED) == 1);
    CHECK(ores_native_vm_started_carriers(host.vm, ORES_NATIVE_VM_TRUSTED_PRIVATE) == 1);
    CHECK(ores_native_vm_started_carriers(host.vm, ORES_NATIVE_VM_MAIN) == 0);
}

static void one_at_a_time(const std::string& file) {
    Host host(file, 1);
    const ActorId id = host.ready("ada", 1);
    host.gate.close("open");
    Replies first, rest;
    host.submit(id, "open", open_account("Ada"), first);
    host.gate.wait_held();
    // The waiting command keeps its place in the queue.
    std::size_t accepted = 0;
    while (host.service.submit(id, "d" + std::to_string(accepted), deposit(1), rest.callback()) == Admission::Accepted) ++accepted;
    CHECK(accepted == Host::QUEUE - 1);
    host.gate.release();
    const auto& replies = rest.wait(accepted);
    for (std::size_t i = 0; i < accepted; ++i) {
        const auto n = static_cast<std::int64_t>(i);
        CHECK(is(replies[i], Status::Committed, n + 2) && balance(*replies[i].state) == n + 1);
    }
    CHECK(is(host.ask(id, "d0", deposit(1)), Status::Committed, 2, true));
    CHECK(host.ask(id, "d0", deposit(2)).status == Status::Conflict);
    const Reply refused = host.ask(id, "w", withdraw(1000));
    CHECK(refused.status == Status::Refused && refused.detail == "insufficient funds");
    CHECK(host.ask(id, "bad", Bytes{9}).status == Status::Refused);
    CHECK(rest.count() == accepted);
}

static void lanes_are_used_again(const std::string& file) {
    Host host(file, 1);
    const ActorId old = host.ready("ada", 1);
    CHECK(is(host.ask(old, "open", open_account("Ada")), Status::Committed, 1));
    ActorId none;
    CHECK(host.service.open(atto_event_sourced_program_v1, "bob", 1, {}, none) == Admission::Full);
    Replies last;
    Waiting<int> closed;
    host.submit(old, "d", deposit(7), last);
    CHECK(host.service.close(old, [&] { closed.put(1); }) == Admission::Accepted);
    closed.wait(1);
    CHECK(is(last.wait(1)[0], Status::Committed, 2));
    const ActorId bob = host.ready("bob", 1);
    CHECK(bob.lane == old.lane);
    const Reply late = host.ask(old, "late", deposit(1));
    CHECK(late.status == Status::Unavailable && late.detail == "CLOSED");
    // A second close of the old actor must not free the lane of the new one.
    closed.got.clear();
    CHECK(host.service.close(old, [&] { closed.put(1); }) == Admission::Accepted);
    closed.wait(1);
    CHECK(host.service.open(atto_event_sourced_program_v1, "ada", 2, {}, none) == Admission::Full);
    CHECK(is(host.ask(bob, "open", open_account("Bob")), Status::Committed, 1));
    closed.got.clear();
    CHECK(host.service.close(bob, [&] { closed.put(1); }) == Admission::Accepted);
    closed.wait(1);
    Opened again;
    host.ready("ada", 2, &again);
    CHECK(again.version == 2 && again.replayed == 0 && balance(again.state) == 7);
}

static void only_the_newest_owner_writes(const std::string& file) {
    Host host(file, 3);
    const ActorId old = host.ready("ada", 5);
    CHECK(is(host.ask(old, "open", open_account("Ada")), Status::Committed, 1));
    const ActorId now = host.ready("ada", 6);
    CHECK(host.ask(old, "d", deposit(1)).status == Status::Stale);
    CHECK(host.ask(old, "e", deposit(1)).status == Status::Unavailable);
    CHECK(is(host.ask(now, "d", deposit(1)), Status::Committed, 2));
    Opens failed;
    const ActorId late = host.open("ada", 4, failed);
    const Reply refused = host.ask(late, "f", deposit(1));
    CHECK(failed.wait(1)[0].error == "STALE_EPOCH");
    CHECK(refused.status == Status::Unavailable && refused.detail == "STALE_EPOCH");
}

static void stopped_while_writing(const std::string& file) {
    Host host(file, 2);
    const ActorId id = host.ready("ada", 1);
    CHECK(is(host.ask(id, "open", open_account("Ada")), Status::Committed, 1));
    host.gate.close("d");
    Replies writing, queued;
    host.submit(id, "d", deposit(3), writing);
    host.gate.wait_held();
    host.submit(id, "e", deposit(4), queued);
    OresNativeActorScheduler* scheduler = ores_native_vm_host_scheduler(host.vm, ORES_NATIVE_VM_SHARED);
    // Generation 1 of the first slot that the service uses.
    const OresNativeActorRef lane{host.plain.scheduler_domain, id.lane, 1};
    CHECK(ores_native_actor_scheduler_stop(scheduler, lane));
    // The callers hear it now. The lane is done only when the disk is.
    CHECK(writing.wait(1)[0].status == Status::OutcomeUnknown);
    CHECK(queued.wait(1)[0].status == Status::Unavailable);
    CHECK(!ores_native_actor_scheduler_poll_done(scheduler, lane));
    host.gate.release();
    while (!ores_native_actor_scheduler_poll_done(scheduler, lane)) std::this_thread::yield();
    CHECK(host.service.submit(id, "f", deposit(1), {}) == Admission::Closed);
    Opened again;
    const ActorId next = host.ready("ada", 2, &again);
    CHECK(again.version == 2 && balance(again.state) == 3);
    CHECK(is(host.ask(next, "d", deposit(3)), Status::Committed, 2, true));
    CHECK(is(host.ask(next, "e", deposit(4)), Status::Committed, 3));
}

static void small_storage_queue_is_refused(const std::string& file) {
    bool refused = false;
    try { Host host(file, 4, 4); } catch (const Error& error) { refused = std::string(error.what()) == "INVALID_SERVICE"; }
    CHECK(refused);
}

static void shutdown_finishes_the_queue(const std::string& file) {
    Opens opens;
    Replies replies;
    {
        Host host(file, 4);
        for (const char* name : {"a", "b", "c", "d"}) {
            const ActorId id = host.open(name, 1, opens);
            host.submit(id, "open", open_account(name), replies);
            for (int i = 0; i < 20; ++i) host.submit(id, "d" + std::to_string(i), deposit(1), replies);
        }
        host.service.shutdown();
        CHECK(replies.count() == 4 * 21);
        CHECK(host.service.submit(ActorId{0, 1}, "late", deposit(1), {}) == Admission::Closed);
    }
    for (const Reply& reply : replies.got) CHECK(reply.status == Status::Committed);
}

static int run(const std::string& file, std::int64_t epoch, std::size_t count) {
    Host host(file, count);
    struct Account {
        ActorId id;
        std::string name;
        std::int64_t version = 0;
    };
    std::vector<Account> accounts(count);
    // Each reply sends the next command, and a line says what was acknowledged.
    std::function<void(Account&)> next = [&](Account& account) {
        const std::int64_t version = account.version + 1;
        Bytes command = version == 1 ? open_account(account.name) : deposit(version);
        CHECK(host.service.submit(account.id, "op-" + std::to_string(version), std::move(command), [&, version](Reply reply) {
            if (reply.status == Status::OutcomeUnknown || reply.status == Status::Unavailable) {
                // The disk failed. This account stops, and the driver decides if that is right.
                std::fprintf(stderr, "%s: %s\n", account.name.c_str(), reply.detail.c_str());
                std::printf("lost %s %lld 0\n", account.name.c_str(), static_cast<long long>(version));
                return;
            }
            CHECK(is(reply, Status::Committed, version));
            std::printf("ack %s %lld %lld\n", account.name.c_str(), static_cast<long long>(version), static_cast<long long>(balance(*reply.state)));
            account.version = version;
            next(account);
        }) == Admission::Accepted);
    };
    for (std::size_t i = 0; i < count; ++i) {
        Account& account = accounts[i];
        account.name = "account-" + std::to_string(i);
        CHECK(host.service.open(atto_event_sourced_program_v1, account.name, epoch, [&](const Opened& opened) {
            CHECK(opened.error.empty());
            std::printf("open %s %lld %lld\n", account.name.c_str(), static_cast<long long>(opened.version), static_cast<long long>(balance(opened.state)));
            account.version = opened.version;
            next(account);
        }, account.id) == Admission::Accepted);
    }
    for (;;) pause();
}

int main(int count, char** args) {
    std::setvbuf(stdout, nullptr, _IOLBF, 1 << 16);
    if (count == 5 && std::string(args[1]) == "run") return run(args[2], std::atoll(args[3]), static_cast<std::size_t>(std::atoll(args[4])));
    if (count != 3) return 64;
    const std::pair<const char*, void (*)(const std::string&)> checks[] = {
        {"other actors run while one waits for the disk", other_actors_run},
        {"an actor takes one command at a time, in order", one_at_a_time},
        {"a closed actor's lane is used again", lanes_are_used_again},
        {"only the newest owner writes", only_the_newest_owner_writes},
        {"an actor is stopped while storage writes", stopped_while_writing},
        {"a storage queue that is too small is refused", small_storage_queue_is_refused},
        {"shutdown finishes the queue", shutdown_finishes_the_queue}};
    int file = 0;
    for (const auto& [name, check] : checks) {
        check(std::string(args[2]) + "/check-" + std::to_string(++file) + ".db");
        std::printf("ok %s\n", name);
    }
    return 0;
}
