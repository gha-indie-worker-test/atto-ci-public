// Host reference only: allocation-free fixed storage, not an Atto guest.
#include <array>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <span>
using B = std::uint8_t;
using Bytes = std::span<const B>;
enum class Status { ok, encoding, capacity };
static bool scalar(std::uint32_t x) { return x <= 0x10ffff && !(x >= 0xd800 && x <= 0xdfff); }
static bool count_utf8(Bytes bytes, std::size_t& count) {
    count = 0;
    for (std::size_t i = 0; i < bytes.size();) {
        const B first = bytes[i];
        std::uint32_t x;
        std::size_t width;
        if (first < 0x80) { x = first; width = 1; }
        else if (first >= 0xc2 && first <= 0xdf) { x = first & 0x1f; width = 2; }
        else if (first >= 0xe0 && first <= 0xef) { x = first & 0x0f; width = 3; }
        else if (first >= 0xf0 && first <= 0xf4) { x = first & 7; width = 4; }
        else return false;
        if (width > bytes.size() - i) return false;
        for (std::size_t j = 1; j < width; ++j) {
            const B next = bytes[i+j];
            if ((next & 0xc0) != 0x80) return false;
            x = (x << 6) | (next & 0x3f);
        }
        if (!scalar(x) || (width == 2 && x < 0x80) || (width == 3 && x < 0x800) || (width == 4 && x < 0x10000)) return false;
        i += width; ++count;
    }
    return true;
}
class Fixed {
    std::span<B> storage;
    std::size_t used = 0, chars = 0;
public:
    explicit Fixed(std::span<B> region) : storage(region) {}
    Fixed(const Fixed&) = delete;
    Fixed& operator=(const Fixed&) = delete;
    Bytes view() const { return storage.first(used); }
    std::size_t len() const { return chars; }
    void clear() { used = chars = 0; }
    Status append(Bytes bytes) {
        std::size_t count;
        if (!count_utf8(bytes, count)) return Status::encoding;
        if (bytes.size() > storage.size() - used) return Status::capacity;
        if (!bytes.empty()) std::memmove(storage.data()+used, bytes.data(), bytes.size());
        used += bytes.size(); chars += count;
        return Status::ok;
    }
    Status append_char(std::uint32_t x) {
        if (!scalar(x)) return Status::encoding;
        std::array<B,4> b{};
        if (x < 0x80) { b[0] = B(x); return append(Bytes(b).first(1)); }
        std::size_t n = x < 0x800 ? 2 : x < 0x10000 ? 3 : 4;
        for (std::size_t j=n-1; j>0; --j) { b[j] = B(0x80 | (x & 63)); x >>= 6; }
        b[0] = B((n==2 ? 0xc0 : n==3 ? 0xe0 : 0xf0) | x);
        return append(Bytes(b).first(n));
    }
};
int main() {
    std::array<B,4> storage{}; Fixed b(storage); std::size_t valid=0;
    for (std::uint32_t x=0; x<=0x10ffff; ++x) {
        b.clear(); auto before=storage;
        if (x>=0xd800 && x<=0xdfff) { assert(b.append_char(x)==Status::encoding && storage==before && b.len()==0); continue; }
        assert(b.append_char(x)==Status::ok && b.len()==1);
        assert(b.view().size()==(x<0x80?1u:x<0x800?2u:x<0x10000?3u:4u));
        std::uint32_t decoded=b.view()[0] & (b.view().size()==1?127u:b.view().size()==2?31u:b.view().size()==3?15u:7u);
        for (std::size_t i=1;i<b.view().size();++i) decoded=(decoded<<6)|(b.view()[i]&63u);
        assert(decoded==x); ++valid;
    }
    assert(valid==1112064);
    std::size_t accepted=0, cases=0;
    for (unsigned n=1;n<=2;++n) for (unsigned i=0;i<(n==1?256u:65536u);++i) {
        std::array<B,2> v{B(n==1?i:i>>8),B(i)};
        bool expected=n==1?v[0]<128:(v[0]<128&&v[1]<128)||(v[0]>=0xc2&&v[0]<=0xdf&&v[1]>=0x80&&v[1]<=0xbf);
        b.clear(); assert(b.append_char('x')==Status::ok); auto before=storage;
        auto result=b.append(Bytes(v).first(n));
        assert((result==Status::ok)==expected);
        if (!expected) assert(storage==before && b.view().size()==1 && b.len()==1);
        accepted+=expected; ++cases;
    }
    assert(accepted==18432 && cases==65792);
    b.clear(); assert(b.append_char(0x1f30d)==Status::ok); auto before=storage;
    assert(b.append_char('x')==Status::capacity && storage==before && b.len()==1);
    std::array<B,3> malformed{0xed,0xa0,0x80};
    assert(b.append(malformed)==Status::encoding && storage==before);
    Fixed empty{std::span<B>()}; assert(empty.append({})==Status::ok && empty.append_char('x')==Status::capacity);
    std::cout << "PASS scalars=" << valid << " surrogate_denials=2048 byte_cases=" << cases << " accepted=" << accepted << '\n';
}
