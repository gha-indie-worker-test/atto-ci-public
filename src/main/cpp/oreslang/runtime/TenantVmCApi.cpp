#include "oreslang/runtime/TenantVmCApi.h"
#include "oreslang/runtime/TenantVm.hpp"
#include "oreslang/runtime/TenantVmGuestLoader.hpp"

#include <condition_variable>
#include <cstring>
#include <list>
#include <memory>
#include <mutex>
#include <vector>

using namespace oreslang::runtime::vm;

struct OresVmCHost { TenantVmHost host; explicit OresVmCHost(HostLimits l) : host(l) {} };
struct OresVmCVm { VmHandle handle; };
struct OresVmCActor { VmActor actor; };
struct OresVmCGuest { LoadedGuest guest; };

namespace {
struct TurnEnd {
    std::uint64_t token;
    TurnResult result;
};
struct TurnQueue {
    std::mutex mutex;
    std::condition_variable changed;
    std::list<std::unique_ptr<TurnEnd>> ends;
    std::uint64_t promised = 0; // turns whose end is not in `ends` yet
    bool closed = false;
    bool finished() const { return closed && promised == 0 && ends.empty(); }
};

// Allocates everything when the turn starts. A carrier then only links it in, which cannot fail.
class QueueListener final : public TurnListener {
public:
    QueueListener(std::shared_ptr<TurnQueue> queue, std::uint64_t token) : queue_(std::move(queue)) {
        end_.push_back(std::make_unique<TurnEnd>(TurnEnd{token, {}}));
    }
    void done(TurnResult result) noexcept override {
        end_.front()->result = std::move(result);
        {
            std::lock_guard<std::mutex> lock(queue_->mutex);
            queue_->ends.splice(queue_->ends.end(), end_);
            --queue_->promised;
        }
        queue_->changed.notify_one();
    }

private:
    std::shared_ptr<TurnQueue> queue_;
    std::list<std::unique_ptr<TurnEnd>> end_;
};
} // namespace

// Shared with the turns that still run, so that the host may free its queue before they end.
struct OresVmCQueue { std::shared_ptr<TurnQueue> queue = std::make_shared<TurnQueue>(); };

namespace {
// Other languages have these numbers compiled in. Renumbering the C++ enums must not compile.
constexpr std::int32_t code(Status s) { return static_cast<std::int32_t>(s); }
constexpr std::int32_t code(FailReason r) { return static_cast<std::int32_t>(r); }
#define SAME(c, cpp) static_assert(c == code(cpp), "the C API's numbers are frozen")
SAME(ORES_VM_C_OK, Status::Ok);
SAME(ORES_VM_C_INVALID_ARGUMENT, Status::InvalidArgument);
SAME(ORES_VM_C_DUPLICATE_TENANT, Status::DuplicateTenant);
SAME(ORES_VM_C_TENANT_QUOTA, Status::TenantQuota);
SAME(ORES_VM_C_HEAP_QUOTA, Status::HeapQuota);
SAME(ORES_VM_C_OUT_OF_ADDRESS_SPACE, Status::OutOfAddressSpace);
SAME(ORES_VM_C_STALE_HANDLE, Status::StaleHandle);
SAME(ORES_VM_C_FOREIGN_HANDLE, Status::ForeignHandle);
SAME(ORES_VM_C_NOT_RUNNING, Status::NotRunning);
SAME(ORES_VM_C_BUSY, Status::Busy);
SAME(ORES_VM_C_PAYLOAD_TOO_LARGE, Status::PayloadTooLarge);
SAME(ORES_VM_C_ACTOR_QUOTA, Status::ActorQuota);
SAME(ORES_VM_C_UNKNOWN_ACTOR, Status::UnknownActor);
SAME(ORES_VM_C_ACTOR_STOPPING, Status::ActorStopping);
SAME(ORES_VM_C_MAILBOX_FULL, Status::MailboxFull);
SAME(ORES_VM_C_HEAP_BUDGET, Status::HeapBudget);
SAME(ORES_VM_C_BAD_KIND, Status::BadKind);
SAME(ORES_VM_C_GUEST_ERROR, Status::GuestError);
SAME(ORES_VM_C_REPLY_TOO_LARGE, Status::ReplyTooLarge);
SAME(ORES_VM_C_TENANT_FAILED, Status::TenantFailed);
SAME(ORES_VM_C_HOST_CLOSED, Status::HostClosed);
SAME(ORES_VM_C_SIGNAL_HANDLER_LOST, Status::SignalHandlerLost);
SAME(ORES_VM_C_ACTOR_RESTARTED, Status::ActorRestarted);
SAME(ORES_VM_C_ACTOR_TERMINATED, Status::ActorTerminated);
SAME(ORES_VM_C_CONFIDENTIAL_COMPUTE_UNAVAILABLE, Status::ConfidentialComputeUnavailable);
SAME(ORES_VM_C_REASON_NONE, FailReason::None);
SAME(ORES_VM_C_REASON_MEMORY_FAULT, FailReason::MemoryFault);
SAME(ORES_VM_C_REASON_WILD_ACCESS, FailReason::WildAccess);
SAME(ORES_VM_C_REASON_STACK_OVERFLOW, FailReason::StackOverflow);
SAME(ORES_VM_C_REASON_TRAP, FailReason::Trap);
SAME(ORES_VM_C_REASON_TURN_DEADLINE, FailReason::TurnDeadline);
SAME(ORES_VM_C_REASON_CPU_BUDGET, FailReason::CpuBudget);
SAME(ORES_VM_C_REASON_HOST_KILL, FailReason::HostKill);
SAME(ORES_VM_C_REASON_HOST_CLOSED, FailReason::HostClosed);
#undef SAME

void report(std::int32_t* status, Status value) { if (status) *status = code(value); }

OresVmCVm* open_vm(OresVmCHost* h, const char* tenant_id, const OresVmGuestModule* module,
                   std::shared_ptr<const void> owner, const VmLimits& limits, std::int32_t* status) {
    auto out = std::make_unique<OresVmCVm>(); // first, so that no VM opens without a handle to end it
    VmSpec spec;
    spec.tenant_id = tenant_id;
    spec.module = module;
    spec.module_owner = std::move(owner);
    spec.limits = limits;
    VmOpenResult result = h->host.open(std::move(spec));
    report(status, result.status);
    if (result.status != Status::Ok) return nullptr;
    out->handle = std::move(result.handle);
    return out.release();
}

VmLimits only_deadline(std::uint32_t turn_deadline_ms) {
    VmLimits limits;
    limits.turn_deadline_ms = turn_deadline_ms;
    return limits;
}

// Calls f(C field, C++ field) for every limit, so that the two directions cannot differ.
template <class C, class Cpp, class F>
void each_limit(C& c, Cpp& cpp, F f) {
#define LIMIT(name) static_assert(sizeof c.name == sizeof cpp.name, #name); f(c.name, cpp.name)
    LIMIT(heap_bytes);
    LIMIT(max_queued_bytes);
    LIMIT(cpu_budget_ms);
    LIMIT(max_actors);
    LIMIT(mailbox_capacity);
    LIMIT(max_inflight);
    LIMIT(max_parallel_turns);
    LIMIT(max_payload_bytes);
    LIMIT(max_reply_bytes);
    LIMIT(turn_deadline_ms);
    LIMIT(restart_budget);
    LIMIT(restart_window_ms);
    LIMIT(restart_backoff_ms);
#undef LIMIT
}
static_assert(sizeof(OresVmCLimits) == 64 && sizeof(OresVmCUsage) == 80, "other languages have these layouts compiled in");
static_assert(sizeof(VmLimits) == 72, "a new limit has to reach the C API too, in a new version of it");

VmLimits from_c(const OresVmCLimits& in) {
    VmLimits out;
    each_limit(in, out, [](const auto& from, auto& to) { to = from; });
    return out;
}
} // namespace

// No C++ exception may cross into a caller in another language.
extern "C" {

uint32_t ores_vm_c_api_version(void) { return ORES_VM_C_API_VERSION; }

OresVmCHost* ores_vm_c_host_new(uint32_t carriers, uint32_t max_vms) {
    HostLimits limits;
    limits.carriers = carriers;
    limits.max_vms = max_vms;
    try { return new OresVmCHost(limits); } catch (...) { return nullptr; }
}
void ores_vm_c_host_free(OresVmCHost* h) { delete h; }

OresVmCVm* ores_vm_c_open(OresVmCHost* h, const char* tenant_id, const OresVmGuestModule* module,
                          uint32_t turn_deadline_ms, int32_t* status) {
    report(status, Status::InvalidArgument);
    if (!h || !tenant_id || !module) return nullptr;
    try {
        return open_vm(h, tenant_id, module, nullptr, only_deadline(turn_deadline_ms), status);
    } catch (...) {
        report(status, Status::HostClosed);
        return nullptr;
    }
}

OresVmCGuest* ores_vm_c_guest_load(const char* path, const char* sha256) {
    if (!path || !sha256) return nullptr;
    try {
        LoadedGuest guest = load_guest_library(path, sha256);
        if (!guest.module) return nullptr;
        return new OresVmCGuest{std::move(guest)};
    } catch (...) {
        return nullptr;
    }
}
void ores_vm_c_guest_free(OresVmCGuest* g) { delete g; }

OresVmCVm* ores_vm_c_open_guest(OresVmCHost* h, const char* tenant_id, const OresVmCGuest* g,
                                uint32_t turn_deadline_ms, int32_t* status) {
    report(status, Status::InvalidArgument);
    if (!h || !tenant_id || !g) return nullptr;
    try {
        return open_vm(h, tenant_id, g->guest.module, g->guest.owner, only_deadline(turn_deadline_ms), status);
    } catch (...) {
        report(status, Status::HostClosed);
        return nullptr;
    }
}
void ores_vm_c_vm_free(OresVmCVm* v) { delete v; }

OresVmCActor* ores_vm_c_spawn(OresVmCHost* h, OresVmCVm* v, uint32_t kind, int32_t* status) {
    report(status, Status::InvalidArgument);
    if (!h || !v) return nullptr;
    try {
        auto out = std::make_unique<OresVmCActor>();
        VmSpawnResult result = h->host.spawn_actor(v->handle, kind);
        report(status, result.status);
        if (result.status != Status::Ok) return nullptr;
        out->actor = std::move(result.actor);
        return out.release();
    } catch (...) {
        report(status, Status::HeapBudget);
        return nullptr;
    }
}
void ores_vm_c_actor_free(OresVmCActor* a) { delete a; }

int32_t ores_vm_c_call(OresVmCHost* h, OresVmCActor* a, const uint8_t* input, uint32_t input_length,
                       uint8_t* output, uint32_t output_capacity, uint32_t* output_length) {
    if (output_length) *output_length = 0;
    if (!h || !a || !output_length || (!input && input_length) || (!output && output_capacity))
        return ORES_VM_C_INVALID_ARGUMENT;
    try {
        std::vector<std::uint8_t> payload;
        if (input_length) payload.assign(input, input + input_length);
        const TurnResult result = h->host.call(a->actor, std::move(payload)).get();
        if (result.status != Status::Ok) return code(result.status);
        *output_length = static_cast<uint32_t>(result.payload.size());
        if (result.payload.size() > output_capacity) return ORES_VM_C_REPLY_TOO_LARGE;
        if (!result.payload.empty()) std::memcpy(output, result.payload.data(), result.payload.size());
        return ORES_VM_C_OK;
    } catch (...) {
        return ORES_VM_C_BUSY;
    }
}

int32_t ores_vm_c_stop_actor(OresVmCHost* h, OresVmCActor* a) {
    if (!h || !a) return ORES_VM_C_INVALID_ARGUMENT;
    try { return code(h->host.stop_actor(a->actor)); } catch (...) { return ORES_VM_C_BUSY; }
}
int32_t ores_vm_c_begin_shutdown(OresVmCHost* h, OresVmCVm* v) {
    if (!h || !v) return ORES_VM_C_INVALID_ARGUMENT;
    try { return code(h->host.begin_shutdown(v->handle)); } catch (...) { return ORES_VM_C_BUSY; }
}
int32_t ores_vm_c_kill(OresVmCHost* h, OresVmCVm* v) {
    if (!h || !v) return ORES_VM_C_INVALID_ARGUMENT;
    try { return code(h->host.kill(v->handle)); } catch (...) { return ORES_VM_C_BUSY; }
}
int32_t ores_vm_c_wait_closed(OresVmCHost* h, OresVmCVm* v) {
    if (!h || !v) return -1;
    try { return code(h->host.wait_closed(v->handle).reason); } catch (...) { return -1; }
}
const char* ores_vm_c_status_name(int32_t status) { return to_string(static_cast<Status>(status)); }
const char* ores_vm_c_reason_name(int32_t reason) { return to_string(static_cast<FailReason>(reason)); }

OresVmCQueue* ores_vm_c_queue_new(void) {
    try { return new OresVmCQueue; } catch (...) { return nullptr; }
}
void ores_vm_c_queue_free(OresVmCQueue* q) { delete q; }

int32_t ores_vm_c_start(OresVmCHost* h, OresVmCActor* a, const uint8_t* input, uint32_t input_length,
                        OresVmCQueue* q, uint64_t token) {
    if (!h || !a || !q || (!input && input_length)) return ORES_VM_C_INVALID_ARGUMENT;
    TurnQueue& queue = *q->queue;
    const auto withdraw = [&queue] {
        {
            std::lock_guard<std::mutex> lock(queue.mutex);
            --queue.promised;
        }
        queue.changed.notify_all(); // a closed queue may just have become finished
    };
    try {
        std::vector<std::uint8_t> payload;
        if (input_length) payload.assign(input, input + input_length);
        std::unique_ptr<TurnListener> listener = std::make_unique<QueueListener>(q->queue, token);
        {
            std::lock_guard<std::mutex> lock(queue.mutex);
            if (queue.closed) return ORES_VM_C_HOST_CLOSED;
            ++queue.promised;
        }
        try {
            const Status status = h->host.start(a->actor, std::move(payload), listener);
            if (status != Status::Ok) withdraw();
            return code(status);
        } catch (...) {
            withdraw();
            throw;
        }
    } catch (...) {
        return ORES_VM_C_BUSY;
    }
}

uint32_t ores_vm_c_queue_take(OresVmCQueue* q, OresVmCTurnEnd* ends, uint32_t capacity) {
    if (!q || !ends || capacity == 0) return 0;
    TurnQueue& queue = *q->queue;
    std::list<std::unique_ptr<TurnEnd>> taken;
    bool finished;
    {
        std::unique_lock<std::mutex> lock(queue.mutex);
        queue.changed.wait(lock, [&queue] { return !queue.ends.empty() || queue.finished(); });
        auto last = queue.ends.begin();
        for (std::uint32_t i = 0; i < capacity && last != queue.ends.end(); ++i) ++last;
        taken.splice(taken.end(), queue.ends, queue.ends.begin(), last);
        finished = queue.finished();
    }
    if (finished) queue.changed.notify_all(); // the other threads that wait
    std::uint32_t count = 0;
    for (auto& end : taken) {
        OresVmCTurnEnd& out = ends[count++];
        out.token = end->token;
        out.reply = end->result.payload.empty() ? nullptr : end->result.payload.data();
        out.reply_length = static_cast<uint32_t>(end->result.payload.size());
        out.status = code(end->result.status);
        out.owner = end.release();
    }
    return count;
}
void ores_vm_c_turn_end_free(const OresVmCTurnEnd* end) {
    if (end) delete static_cast<TurnEnd*>(end->owner);
}

void ores_vm_c_queue_close(OresVmCQueue* q) {
    if (!q) return;
    {
        std::lock_guard<std::mutex> lock(q->queue->mutex);
        q->queue->closed = true;
    }
    q->queue->changed.notify_all();
}

void ores_vm_c_default_limits(OresVmCLimits* out) {
    if (!out) return;
    const VmLimits defaults;
    each_limit(*out, defaults, [](auto& to, const auto& from) { to = from; });
}
OresVmCVm* ores_vm_c_open_limited(OresVmCHost* h, const char* tenant_id, const OresVmGuestModule* module,
                                  const OresVmCLimits* limits, int32_t* status) {
    report(status, Status::InvalidArgument);
    if (!h || !tenant_id || !module || !limits) return nullptr;
    try {
        return open_vm(h, tenant_id, module, nullptr, from_c(*limits), status);
    } catch (...) {
        report(status, Status::HostClosed);
        return nullptr;
    }
}
OresVmCVm* ores_vm_c_open_guest_limited(OresVmCHost* h, const char* tenant_id, const OresVmCGuest* g,
                                        const OresVmCLimits* limits, int32_t* status) {
    report(status, Status::InvalidArgument);
    if (!h || !tenant_id || !g || !limits) return nullptr;
    try {
        return open_vm(h, tenant_id, g->guest.module, g->guest.owner, from_c(*limits), status);
    } catch (...) {
        report(status, Status::HostClosed);
        return nullptr;
    }
}

int32_t ores_vm_c_usage(OresVmCHost* h, OresVmCVm* v, OresVmCUsage* out) {
    if (!h || !v || !out) return ORES_VM_C_INVALID_ARGUMENT;
    *out = {};
    const auto totals = [out](const auto& from) {
        out->turns = from.turns;
        out->turn_ns = from.cpu_ns;
        out->actor_restarts = from.actor_restarts;
        out->actors_terminated = from.actors_terminated;
        out->mail_lost = from.mail_lost;
        out->mail_abandoned = from.mail_abandoned;
    };
    try {
        const VmSnapshot now = h->host.snapshot(v->handle);
        if (now.status == Status::StaleHandle) { // it has ended, or is about to have
            const VmTerminal last = h->host.wait_closed(v->handle);
            totals(last);
            return ORES_VM_C_OK;
        }
        if (now.status != Status::Ok) return code(now.status);
        totals(now);
        out->committed_bytes = now.committed_bytes;
        out->used_bytes = now.used_bytes;
        out->live_actors = now.live_actors;
        out->waiting_messages = now.inflight;
        return ORES_VM_C_OK;
    } catch (...) {
        return ORES_VM_C_BUSY;
    }
}

} // extern "C"
