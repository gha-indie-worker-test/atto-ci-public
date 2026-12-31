// Independent source-free reference. No production Atto code or ABI certification.
#include <array>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <string_view>
#include <utility>

constexpr uint64_t LIMIT = uint64_t{1} << 32;
enum class Shape { Wrap, Result, Option };
enum class Exit { Normal, Throw, Raise, Panic, Cancel, HostFatal };
enum class Tag { Ok, ErrAbsence, ErrOriginal, Existing, Bypass };
enum class Domain { Stack, Heap };
struct Input { Exit exit; bool present; uint64_t handle, value, error; };
struct Output { Tag tag; uint64_t value; Exit exit; auto operator<=>(const Output&) const = default; };

// A simple independent contract oracle, ordered by shape and then exit.
Output oracle(Shape shape, const Input& v) {
    if (v.exit == Exit::Throw) return {Tag::ErrOriginal, v.error, Exit::Normal};
    if (v.exit != Exit::Normal) return {Tag::Bypass, v.handle, v.exit};
    switch (shape) {
        case Shape::Wrap: return {Tag::Ok, v.handle, Exit::Normal};
        case Shape::Result: return {Tag::Existing, v.handle, Exit::Normal};
        case Shape::Option: return v.present ? Output{Tag::Ok, v.value, Exit::Normal}
                                             : Output{Tag::ErrAbsence, 0, Exit::Normal};
    }
    std::abort();
}
// Candidate algorithm: evaluation occurs once, shape is statically supplied.
template <class Eval> Output normalize(Shape shape, Eval&& eval) {
    const Input input = std::forward<Eval>(eval)();
    switch (input.exit) {
        case Exit::Normal: break;
        case Exit::Throw: return {Tag::ErrOriginal, input.error, Exit::Normal};
        default: return {Tag::Bypass, input.handle, input.exit};
    }
    if (shape == Shape::Option) {
        if (!input.present) return {Tag::ErrAbsence, 0, Exit::Normal};
        return {Tag::Ok, input.value, Exit::Normal};
    }
    return {shape == Shape::Result ? Tag::Existing : Tag::Ok, input.handle, Exit::Normal};
}
// The absence tag is symbolic, and 0 is an unused field, NOT an ABI error code.
constexpr bool range_ok(uint32_t offset, uint64_t cap) {
    return cap <= LIMIT && offset >= 8 && (offset & 7u) == 0 &&
           uint64_t{offset} + 16 <= cap;
}
constexpr bool range_oracle(uint32_t offset, uint64_t cap) {
    if (cap > LIMIT || offset < 8 || offset % 8 != 0 || cap < 16) return false;
    return uint64_t{offset} <= cap - 16;
}
struct Ref { Domain domain; uint32_t owner; uint64_t generation; uint32_t offset; bool live; };
bool publish(const Ref& r, Domain expected_domain, uint32_t expected_owner,
             uint64_t expected_generation, uint64_t cap, bool owner_authorized,
             bool frame_live, bool escaping) {
    return range_ok(r.offset, cap) && r.live && r.domain == expected_domain &&
        r.owner == expected_owner && r.generation == expected_generation && owner_authorized &&
        (r.domain == Domain::Heap || (frame_live && !escaping));
}
bool publish_oracle(const Ref& r, Domain domain, uint32_t owner, uint64_t generation,
                    uint64_t cap, bool authority, bool frame_live, bool escaping) {
    if (!range_oracle(r.offset, cap) || !r.live || !authority) return false;
    if (r.domain != domain || r.owner != owner || r.generation != generation) return false;
    if (r.domain == Domain::Stack && (!frame_live || escaping)) return false;
    return true;
}
void require(bool ok, std::string_view name) {
    if (!ok) { std::cerr << "FAIL " << name << '\n'; std::exit(1); }
}
int main() {
    constexpr std::array<uint64_t, 7> values{0,1,7,42,0xffffffffULL,0x100000000ULL,UINT64_MAX};
    constexpr std::array<uint32_t, 14> offsets{0,1,7,8,9,15,16,24,0x7ffffff8u,0x80000000u,0xffffffe8u,0xfffffff0u,0xfffffff8u,UINT32_MAX};
    constexpr std::array<uint64_t, 12> caps{0,7,8,15,16,23,24,32,0x80000010ULL, LIMIT-1, LIMIT, LIMIT+1};
    uint64_t semantic=0, ranges=0, provenance=0;
    for (auto shape : {Shape::Wrap,Shape::Result,Shape::Option})
      for (auto exit : {Exit::Normal,Exit::Throw,Exit::Raise,Exit::Panic,Exit::Cancel,Exit::HostFatal})
       for (bool present : {false,true}) for (auto h:values) for(auto v:values) for(auto e:values) {
        Input in{exit,present,h,v,e}; unsigned evaluations=0;
        Output actual=normalize(shape,[&]{++evaluations;return in;});
        require(evaluations==1,"once"); require(actual==oracle(shape,in),"normalization"); ++semantic;
       }
    for (auto off:offsets) for (auto cap:caps) {
        require(range_ok(off,cap)==range_oracle(off,cap),"range");
        if(range_ok(off,cap)) require(uint64_t{off}+15<cap && uint64_t{off}+8<=UINT32_MAX,"field");
        ++ranges;
    }
    for(auto d:{Domain::Stack,Domain::Heap}) for(auto expected:{Domain::Stack,Domain::Heap})
     for(uint32_t owner:{1u,2u}) for(uint32_t expected_owner:{1u,2u})
      for(auto g:values) for(auto expected_g:values) for(auto off:offsets) for(auto cap:caps)
       for(bool live:{false,true}) for(bool authority:{false,true}) for(bool frame_live:{false,true}) for(bool escaping:{false,true}) {
        Ref r{d,owner,g,off,live};
        require(publish(r,expected,expected_owner,expected_g,cap,authority,frame_live,escaping)==
                publish_oracle(r,expected,expected_owner,expected_g,cap,authority,frame_live,escaping),"provenance"); ++provenance;
       }
    std::cout<<"semantic cases="<<semantic<<" range cases="<<ranges<<" provenance cases="<<provenance<<" failures=0\n";
}
