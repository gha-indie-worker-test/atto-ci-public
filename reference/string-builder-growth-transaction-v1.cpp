// Host-only transaction reference. Fixed physical arena, not a production allocator.
#include <array>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <span>
#include <limits>
using Byte = std::uint8_t;
struct Handle { std::uint32_t slot=0, generation=0; bool operator==(const Handle&) const = default; };
enum class Fault { none, reserve, copy, before_publish };
enum class Status { ok, quota, busy, stale, injected };
struct Slot { std::array<Byte,8> bytes{}; std::uint32_t generation=0; unsigned cap=0; bool active=false; bool operator==(const Slot&) const = default; };
struct Arena {
    std::array<Slot,2> slots{};
    unsigned quota=16, charged=0;
    bool operator==(const Arena&) const = default;
    bool live(Handle h) const {
        return h.slot<slots.size() && slots[h.slot].active &&
            slots[h.slot].generation==h.generation;
    }
    bool allocate(unsigned cap, Handle& out) {
        if(cap==0 || cap>8 || charged>quota || cap>quota-charged) return false;
        for(std::uint32_t i=0;i<slots.size();++i) {
            auto& s=slots[i];
            if(s.active || s.generation==std::numeric_limits<std::uint32_t>::max()) continue;
            ++s.generation; s.bytes.fill(0); s.cap=cap; s.active=true;
            charged+=cap; out={i,s.generation}; return true;
        }
        return false;
    }
    void retire(Handle h) {
        assert(live(h)); auto& s=slots[h.slot];
        assert(s.cap<=charged); charged-=s.cap;
        s.bytes.fill(0); s.cap=0; s.active=false;
    }
};
struct Builder { Handle h{}; unsigned used=0; bool loan=false; bool operator==(const Builder&) const = default; };
// Successful reserve may consume a generation even on rollback; generation never rewinds.
// No ordinary failure after publication. All copy targets are unpublished until commit.
static Status grow(Arena& a, Builder& b, unsigned target, Fault fault) {
    if(!a.live(b.h)) return Status::stale;
    if(b.loan) return Status::busy;
    const auto old=b.h;
    const auto oldcap=a.slots[old.slot].cap;
    if(b.used>oldcap || target<oldcap || target>8) return Status::quota;
    if(target==oldcap) return Status::ok;
    if(fault==Fault::reserve) return Status::injected;
    Handle fresh;
    if(!a.allocate(target,fresh)) return Status::quota;
    for(unsigned i=0;i<b.used;++i) {
        a.slots[fresh.slot].bytes[i]=a.slots[old.slot].bytes[i];
        if(fault==Fault::copy) { a.retire(fresh); return Status::injected; }
    }
    if(fault==Fault::copy || fault==Fault::before_publish) {
        a.retire(fresh); return Status::injected;
    }
    b.h=fresh;
    a.retire(old);
    return Status::ok;
}
int main() {
    unsigned cases=0, successes=0, failures=0;
    for(unsigned quota=1;quota<=16;++quota)
    for(unsigned cap=1;cap<=8;++cap) {
        if(cap>quota) continue;
        for(unsigned used=0;used<=cap;++used)
        for(unsigned target=cap;target<=8;++target)
        for(bool loan:{false,true})
        for(Fault f:{Fault::none,Fault::reserve,Fault::copy,Fault::before_publish}) {
            Arena a; a.quota=quota; Builder b;
            assert(a.allocate(cap,b.h)); b.used=used; b.loan=loan;
            for(unsigned i=0;i<used;++i) a.slots[b.h.slot].bytes[i]=Byte(i+65);
            const auto old=b; const auto before=a;
            const auto result=grow(a,b,target,f);
            const bool success=!loan && (target==cap || (f==Fault::none && target<=quota-cap));
            assert((result==Status::ok)==success);
            if(success) {
                ++successes;
                assert(a.live(b.h) && a.charged==target && b.used==used);
                assert(a.slots[b.h.slot].cap==target);
                for(unsigned i=0;i<used;++i) assert(a.slots[b.h.slot].bytes[i]==Byte(i+65));
                for(unsigned i=used;i<8;++i) assert(a.slots[b.h.slot].bytes[i]==0);
                if(target!=cap) assert(!a.live(old.h));
                else assert(a==before && b==old);
            } else {
                ++failures;
                assert(b==old && a.live(old.h) && a.charged==before.charged);
                assert(a.slots[old.h.slot]==before.slots[old.h.slot]);
                const auto other=1u-old.h.slot;
                assert(!a.slots[other].active && a.slots[other].cap==0);
                assert(a.slots[other].generation>=before.slots[other].generation);
                for(Byte v:a.slots[other].bytes) assert(v==0);
            }
            ++cases;
        }
    }
    Arena a; Builder b; assert(a.allocate(1,b.h)); auto old=b.h;
    a.slots[1].generation=std::numeric_limits<std::uint32_t>::max();
    assert(grow(a,b,2,Fault::none)==Status::quota && b.h==old && a.charged==1);
    a.retire(old);
    assert(grow(a,b,2,Fault::none)==Status::stale && a.charged==0);
    Handle next; assert(a.allocate(1,next)); assert(next!=old && !a.live(old));
    std::cout<<"PASS cases="<<cases<<" successes="<<successes<<" failures="<<failures
             <<" generation_controls=3\n";
}
