#pragma once
/* The shared tenant-VM core, for hosts in other languages: Cranelift, .NET, Java and Graal embed it
 * through these functions instead of writing their own sandbox.
 *
 * Guest code only ever runs on the host's own carrier threads, never on a caller's thread, so it
 * never runs on a thread that the calling language's runtime manages.
 *
 * FROZEN: every number and signature below. Additions go at the end and raise ORES_VM_C_API_VERSION.
 * tests/tenant-vm/hostile-suite holds the attacks that each embedding host has to survive.
 *
 * A handle may be used from any thread. The caller must not free one while another call uses it, and
 * must free every VM and actor handle before the host. Every function accepts NULL handles. */
#include "oreslang/runtime/TenantVmGuestAbi.h"
#include <stdint.h>
#if defined(TENANT_VM_C_API_EXPORT)
#define ORES_VM_C_API __attribute__((visibility("default")))
#else
#define ORES_VM_C_API
#endif
#ifdef __cplusplus
extern "C" {
#endif
#define ORES_VM_C_API_VERSION 3u
/* Call this first and refuse to run if it is lower than the version you were written for. */
ORES_VM_C_API uint32_t ores_vm_c_api_version(void);

enum {
    ORES_VM_C_OK = 0,
    ORES_VM_C_INVALID_ARGUMENT = 1,
    ORES_VM_C_DUPLICATE_TENANT = 2,
    ORES_VM_C_TENANT_QUOTA = 3,
    ORES_VM_C_HEAP_QUOTA = 4,
    ORES_VM_C_OUT_OF_ADDRESS_SPACE = 5,
    ORES_VM_C_STALE_HANDLE = 6,
    ORES_VM_C_FOREIGN_HANDLE = 7,
    ORES_VM_C_NOT_RUNNING = 8,
    ORES_VM_C_BUSY = 9,
    ORES_VM_C_PAYLOAD_TOO_LARGE = 10,
    ORES_VM_C_ACTOR_QUOTA = 11,
    ORES_VM_C_UNKNOWN_ACTOR = 12,
    ORES_VM_C_ACTOR_STOPPING = 13,
    ORES_VM_C_MAILBOX_FULL = 14,
    ORES_VM_C_HEAP_BUDGET = 15,
    ORES_VM_C_BAD_KIND = 16,
    ORES_VM_C_GUEST_ERROR = 17,
    ORES_VM_C_REPLY_TOO_LARGE = 18,
    ORES_VM_C_TENANT_FAILED = 19,
    ORES_VM_C_HOST_CLOSED = 20,
    ORES_VM_C_SIGNAL_HANDLER_LOST = 21,
    ORES_VM_C_ACTOR_RESTARTED = 22,
    ORES_VM_C_ACTOR_TERMINATED = 23,
    ORES_VM_C_CONFIDENTIAL_COMPUTE_UNAVAILABLE = 24
};
/* Why a VM ended. */
enum {
    ORES_VM_C_REASON_NONE = 0,
    ORES_VM_C_REASON_MEMORY_FAULT = 1,
    ORES_VM_C_REASON_WILD_ACCESS = 2,
    ORES_VM_C_REASON_STACK_OVERFLOW = 3,
    ORES_VM_C_REASON_TRAP = 4,
    ORES_VM_C_REASON_TURN_DEADLINE = 5,
    ORES_VM_C_REASON_CPU_BUDGET = 6,
    ORES_VM_C_REASON_HOST_KILL = 7,
    ORES_VM_C_REASON_HOST_CLOSED = 8
};

typedef struct OresVmCHost OresVmCHost;
typedef struct OresVmCVm OresVmCVm;
typedef struct OresVmCActor OresVmCActor;
typedef struct OresVmCGuest OresVmCGuest;

ORES_VM_C_API OresVmCHost* ores_vm_c_host_new(uint32_t carriers, uint32_t max_vms);
/* Kills every remaining VM. */
ORES_VM_C_API void ores_vm_c_host_free(OresVmCHost*);
/* TRUSTED code only: nothing checks that `module` follows the guest ABI's addressing rule. Tenants'
 * code goes through ores_vm_c_guest_load. */
ORES_VM_C_API OresVmCVm* ores_vm_c_open(OresVmCHost*, const char* tenant_id, const OresVmGuestModule* module,
                                        uint32_t turn_deadline_ms, int32_t* status);
/* A lowered guest library, admitted by its SHA-256. NULL if it is not exactly those bytes. */
ORES_VM_C_API OresVmCGuest* ores_vm_c_guest_load(const char* path, const char* sha256_hex);
ORES_VM_C_API void ores_vm_c_guest_free(OresVmCGuest*);
/* The VM keeps the library mapped for as long as it needs it. */
ORES_VM_C_API OresVmCVm* ores_vm_c_open_guest(OresVmCHost*, const char* tenant_id, const OresVmCGuest*,
                                              uint32_t turn_deadline_ms, int32_t* status);
/* Frees the handle only. The VM goes on until it is killed, shut down, or its host is freed. */
ORES_VM_C_API void ores_vm_c_vm_free(OresVmCVm*);
ORES_VM_C_API OresVmCActor* ores_vm_c_spawn(OresVmCHost*, OresVmCVm*, uint32_t kind, int32_t* status);
/* Frees the handle only. The actor goes on. */
ORES_VM_C_API void ores_vm_c_actor_free(OresVmCActor*);
/* Blocks the caller until the turn ends. If `output` is too small the status is
 * ORES_VM_C_REPLY_TOO_LARGE and *output_length is the size needed, but the turn has already run. */
ORES_VM_C_API int32_t ores_vm_c_call(OresVmCHost*, OresVmCActor*, const uint8_t* input, uint32_t input_length,
                                     uint8_t* output, uint32_t output_capacity, uint32_t* output_length);
/* Queued mail still runs; then the actor ends. */
ORES_VM_C_API int32_t ores_vm_c_stop_actor(OresVmCHost*, OresVmCActor*);
/* Queued mail still runs; then the VM ends. */
ORES_VM_C_API int32_t ores_vm_c_begin_shutdown(OresVmCHost*, OresVmCVm*);
ORES_VM_C_API int32_t ores_vm_c_kill(OresVmCHost*, OresVmCVm*);
/* Blocks until the VM's memory is gone and no thread can be inside it. Returns an
 * ORES_VM_C_REASON_ value, or -1 for a NULL handle. */
ORES_VM_C_API int32_t ores_vm_c_wait_closed(OresVmCHost*, OresVmCVm*);
ORES_VM_C_API const char* ores_vm_c_status_name(int32_t status);
ORES_VM_C_API const char* ores_vm_c_reason_name(int32_t reason);

/* ---- Added in version 2: turns that do not hold a thread ----
 *
 * Start turns from any thread, and let one thread of your own take the ends out of a queue. There is no
 * callback, because it would run on a carrier. A language runtime would then manage that thread, and
 * could stop it or inspect it in the middle of a guest. */
typedef struct OresVmCQueue OresVmCQueue;
typedef struct OresVmCTurnEnd {
    uint64_t token;        /* the one given to ores_vm_c_start */
    const uint8_t* reply;  /* NULL if it is empty. Valid until ores_vm_c_turn_end_free. */
    uint32_t reply_length;
    int32_t status;
    void* owner;           /* of the reply */
} OresVmCTurnEnd;

ORES_VM_C_API OresVmCQueue* ores_vm_c_queue_new(void);
/* Ends that nobody took are dropped, and so are those of turns that still run. No thread may be inside
 * ores_vm_c_queue_take. */
ORES_VM_C_API void ores_vm_c_queue_free(OresVmCQueue*);
/* Never blocks. If the status is ORES_VM_C_OK, the queue gets exactly one end with this token, perhaps
 * before this returns. With any other status it gets none. */
ORES_VM_C_API int32_t ores_vm_c_start(OresVmCHost*, OresVmCActor*, const uint8_t* input, uint32_t input_length,
                                      OresVmCQueue*, uint64_t token);
/* Blocks until there is an end, then takes up to `capacity` of them. Returns how many. Returns 0 only if
 * the queue is closed and every end has been taken. Go by the token, not by the order: the ends of two
 * turns can arrive the other way round, even if they are turns of one actor. */
ORES_VM_C_API uint32_t ores_vm_c_queue_take(OresVmCQueue*, OresVmCTurnEnd* ends, uint32_t capacity);
/* Once for each end that was taken. */
ORES_VM_C_API void ores_vm_c_turn_end_free(const OresVmCTurnEnd*);
/* Refuses new turns with ORES_VM_C_HOST_CLOSED. Those that run still get their end. */
ORES_VM_C_API void ores_vm_c_queue_close(OresVmCQueue*);

/* ---- Added in version 3: limits and usage of each tenant ---- */
/* Start from ores_vm_c_default_limits. Zero is refused, except where it has a meaning below. The names behind the
 * arrows are the statuses and reasons that a tenant at its limit gets. */
typedef struct OresVmCLimits {
    uint64_t heap_bytes;          /* memory of all its actors -> HEAP_BUDGET. Counts against the host's total from the start */
    uint64_t max_queued_bytes;    /* host memory that its mail may hold -> BUSY */
    uint64_t cpu_budget_ms;       /* turn time over its whole life, 0 = no limit -> it ends, REASON_CPU_BUDGET */
    uint32_t max_actors;          /* alive at once -> ACTOR_QUOTA */
    uint32_t mailbox_capacity;    /* messages waiting for one actor -> MAILBOX_FULL */
    uint32_t max_inflight;        /* messages waiting in the whole tenant -> BUSY */
    uint32_t max_parallel_turns;  /* threads it can hold at once; more turns wait */
    uint32_t max_payload_bytes;   /* one message -> PAYLOAD_TOO_LARGE */
    uint32_t max_reply_bytes;     /* one reply -> REPLY_TOO_LARGE */
    uint32_t turn_deadline_ms;    /* CPU time of one turn */
    uint32_t restart_budget;      /* restarts of one actor in the window, 0 = none -> ACTOR_TERMINATED */
    uint32_t restart_window_ms;
    uint32_t restart_backoff_ms;  /* before its next turn, doubling with each failure in the window. 0 = no wait */
} OresVmCLimits;
ORES_VM_C_API void ores_vm_c_default_limits(OresVmCLimits*);
/* As ores_vm_c_open and ores_vm_c_open_guest. */
ORES_VM_C_API OresVmCVm* ores_vm_c_open_limited(OresVmCHost*, const char* tenant_id, const OresVmGuestModule* module,
                                                const OresVmCLimits*, int32_t* status);
ORES_VM_C_API OresVmCVm* ores_vm_c_open_guest_limited(OresVmCHost*, const char* tenant_id, const OresVmCGuest*,
                                                      const OresVmCLimits*, int32_t* status);

typedef struct OresVmCUsage {
    /* Only grow. After the tenant has ended they are final, and stay readable for as long as its handle. */
    uint64_t turns;              /* that were started */
    uint64_t turn_ns;            /* how long they held a thread: elapsed time, so it includes waiting for a busy CPU */
    uint64_t actor_restarts;
    uint64_t actors_terminated;  /* they spent their restart budget */
    uint64_t mail_lost;          /* by restarts, where no caller could be told */
    uint64_t mail_abandoned;     /* was waiting for an actor that was terminated */
    /* Of this moment. Zero after the tenant has ended. */
    uint64_t committed_bytes;    /* memory taken from the system */
    uint64_t used_bytes;         /* of it, given to actors */
    uint64_t live_actors;
    uint64_t waiting_messages;
} OresVmCUsage;
/* Can wait for a moment while the tenant ends. */
ORES_VM_C_API int32_t ores_vm_c_usage(OresVmCHost*, OresVmCVm*, OresVmCUsage*);
#ifdef __cplusplus
}
#endif
