// Host-only single-owner reference; no concurrent/signal-handler access.
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>

struct Record { std::uint64_t actor, generation, sequence, kind; };
enum class Outcome { recorded, full, stale, exhausted };
template<std::size_t N> class Recorder {
    std::array<Record, N> slots{};
    std::size_t used = 0;
    std::uint64_t actor, generation, next, lost = 0;
    bool loss_saturated = false;
    void drop() noexcept {
        if (lost == std::numeric_limits<std::uint64_t>::max()) loss_saturated = true;
        else ++lost;
    }
public:
    explicit Recorder(std::uint64_t a, std::uint64_t g, std::uint64_t start = 0) noexcept
        : actor(a), generation(g), next(start) {}
    Outcome record(std::uint64_t g, std::uint64_t kind) noexcept {
        if (g != generation) return Outcome::stale;
        if (next == std::numeric_limits<std::uint64_t>::max()) { drop(); return Outcome::exhausted; }
        const auto sequence = next++;
        if (used == N) { drop(); return Outcome::full; }
        slots[used++] = Record{actor, generation, sequence, kind};
        return Outcome::recorded;
    }
    bool read(std::size_t i, Record& out) const noexcept {
        if (i >= used) return false;
        out = slots[i]; return true;
    }
    std::size_t count() const noexcept { return used; }
    std::uint64_t dropped() const noexcept { return lost; }
    bool saturated() const noexcept { return loss_saturated; }
};
static unsigned checks = 0;
static void require(bool ok) { ++checks; if (!ok) std::abort(); }
int main() {
    constexpr auto max = std::numeric_limits<std::uint64_t>::max();
    for (std::uint64_t gen = 0; gen < 8; ++gen) {
        for (unsigned mask = 0; mask < 256; ++mask) {
            Recorder<3> r(17, gen); unsigned valid = 0;
            for (unsigned i = 0; i < 8; ++i) {
                bool own = (mask >> i) & 1u;
                const auto expected = !own ? Outcome::stale : valid < 3 ? Outcome::recorded : Outcome::full;
                require(r.record(own ? gen : gen + 1, i) == expected);
                if (own) {
                    if (valid < 3) { Record v{}; require(r.read(valid, v)); require(v.actor == 17 && v.generation == gen && v.sequence == valid && v.kind == i); }
                    ++valid;
                }
                require(r.count() == (valid < 3 ? valid : 3));
                require(r.dropped() == (valid > 3 ? valid - 3 : 0));
                Record v{1,2,3,4}; require(!r.read(r.count(), v)); require(v.actor == 1 && v.generation == 2 && v.sequence == 3 && v.kind == 4);
            }
        }
    }
    Recorder<0> empty(2, 3); require(empty.record(3, 0) == Outcome::full); require(empty.count() == 0 && empty.dropped() == 1);
    Recorder<2> edge(4, 5, max - 1); require(edge.record(5, 7) == Outcome::recorded); require(edge.record(5, 8) == Outcome::exhausted); require(edge.record(5, 9) == Outcome::exhausted); require(edge.count() == 1 && edge.dropped() == 2 && !edge.saturated());
    Record v{}; require(edge.read(0, v) && v.sequence == max - 1);
    std::printf("%u checks passed\n", checks);
}
