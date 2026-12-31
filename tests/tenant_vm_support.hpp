// Shared by the hosts that run AttoAssembly in the real TenantVm runtime.
#pragma once
#include "oreslang/runtime/TenantVm.hpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using namespace oreslang::runtime::vm;
extern "C" const OresVmGuestModule ores_vm_guest_module;

#define CHECK(c) do { if (!(c)) { std::printf("FAIL line %d: %s\n", __LINE__, #c); std::fflush(stdout); std::_Exit(1); } } while (0)

static inline std::vector<std::uint8_t> word(std::uint32_t v) {
    std::vector<std::uint8_t> b(4); std::memcpy(b.data(), &v, 4); return b;
}
static inline TurnResult call(TenantVmHost& host, const VmActor& actor, std::uint32_t v) { return host.call(actor, word(v)).get(); }
static inline std::uint32_t reply(const TurnResult& r) {
    CHECK(r.status == Status::Ok); CHECK(r.payload.size() == 4);
    std::uint32_t v; std::memcpy(&v, r.payload.data(), 4); return v;
}
static inline VmHandle open(TenantVmHost& host, const char* id, VmLimits limits = {}) {
    VmSpec spec; spec.tenant_id = id; spec.module = &ores_vm_guest_module; spec.limits = limits;
    auto opened = host.open(spec); CHECK(opened.status == Status::Ok); return opened.handle;
}
static inline VmActor spawn(TenantVmHost& host, const VmHandle& vm, std::uint32_t kind) {
    auto s = host.spawn_actor(vm, kind); CHECK(s.status == Status::Ok); return s.actor;
}
