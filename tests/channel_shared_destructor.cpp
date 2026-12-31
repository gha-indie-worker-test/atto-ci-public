// HOST_ONLY: fixed storage and actual destructor sequencing, not a guest allocator.
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>

struct Audit {
    std::atomic<unsigned> constructed{0}, destroyed{0};
    std::atomic<bool> pause{false}, entered{false}, resume{false};
};
struct Payload {
    int value;
    Audit& audit;
    Payload(int v, Audit& a) noexcept : value(v), audit(a) { ++audit.constructed; }
    ~Payload() noexcept {
        audit.entered.store(true);
        if (audit.pause.load()) {
            while (!audit.resume.load()) audit.resume.wait(false);
        }
        ++audit.destroyed;
    }
};
class Slot {
public:
    struct Handle { const Slot* slot; std::uint32_t generation; unsigned id; };
    struct Lease { const Slot* slot; std::uint32_t generation; unsigned id; };
private:
    enum class Phase { empty, live, destroying };
    std::mutex mutex;
    Phase phase = Phase::empty;
    std::uint32_t generation = 0;
    unsigned strong = 0, issued = 0, readers = 0, read_issued = 0;
    alignas(Payload) unsigned char storage[sizeof(Payload)];
    Payload* payload = nullptr;
    static unsigned fresh(unsigned used) noexcept {
        const unsigned free = (~used) & 0xffu;
        return free & (0u - free);
    }
    static bool single(unsigned id) noexcept { return id && id <= 0xffu && !(id & (id - 1)); }
    template<class Token> bool valid(Token h, unsigned mask) const noexcept {
        return phase == Phase::live && h.slot == this && h.generation == generation &&
            single(h.id) && (mask & h.id);
    }
    void finish(std::unique_lock<std::mutex>& lock) {
        if (strong || readers) return;
        phase = Phase::destroying;
        auto* retiring = payload;
        lock.unlock();
        std::destroy_at(retiring);
        lock.lock();
        payload = nullptr;
        phase = Phase::empty;
    }
public:
    ~Slot() { assert(phase == Phase::empty); }
    std::optional<Handle> emplace(int value, Audit& audit) {
        std::lock_guard lock(mutex);
        if (phase != Phase::empty || generation == UINT32_MAX) return {};
        ++generation;
        payload = std::construct_at(reinterpret_cast<Payload*>(storage), value, audit);
        strong = issued = 1;
        readers = read_issued = 0;
        phase = Phase::live;
        return Handle{this, generation, 1};
    }
    std::optional<Handle> retain(Handle h) {
        std::lock_guard lock(mutex);
        if (!valid(h, strong)) return {};
        const auto bit = fresh(issued);
        if (!bit) return {};
        strong |= bit; issued |= bit;
        return Handle{this, generation, bit};
    }
    std::optional<Lease> begin(Handle h) {
        std::lock_guard lock(mutex);
        if (!valid(h, strong)) return {};
        const auto bit = fresh(read_issued);
        if (!bit) return {};
        readers |= bit; read_issued |= bit;
        return Lease{this, generation, bit};
    }
    std::optional<int> read(Lease h) {
        std::lock_guard lock(mutex);
        if (!valid(h, readers)) return {};
        return payload->value;
    }
    bool drop(Handle h) {
        std::unique_lock lock(mutex);
        if (!valid(h, strong)) return false;
        strong &= ~h.id;
        finish(lock);
        return true;
    }
    bool end(Lease h) {
        std::unique_lock lock(mutex);
        if (!valid(h, readers)) return false;
        readers &= ~h.id;
        finish(lock);
        return true;
    }
};
int main() {
    { Audit audit; Slot slot, other;
      auto h = slot.emplace(42, audit).value();
      auto h2 = slot.retain(h).value(); auto r = slot.begin(h2).value();
      assert(!other.drop(h)); assert(!other.read(r));
      assert(slot.drop(h)); assert(!slot.drop(h)); assert(slot.drop(h2));
      assert(!slot.retain(h2)); assert(slot.read(r) == 42);
      assert(!slot.emplace(7, audit)); assert(audit.destroyed == 0);
      assert(slot.end(r)); assert(!slot.end(r)); assert(audit.destroyed == 1);
      auto next = slot.emplace(7, audit).value();
      assert(!slot.drop(h2)); assert(!slot.read(r)); assert(!slot.end(r));
      assert(slot.drop(next)); assert(audit.constructed == 2 && audit.destroyed == 2); }
    { Audit audit; Slot slot;
      auto h = slot.emplace(42, audit).value(); audit.pause = true;
      std::thread finalizer([&]{ assert(slot.drop(h)); });
      while (!audit.entered.load()) std::this_thread::yield();
      assert(!slot.emplace(7, audit)); assert(!slot.drop(h)); assert(!slot.begin(h));
      assert(audit.destroyed == 0); audit.resume = true; audit.resume.notify_all();
      finalizer.join(); auto next = slot.emplace(7, audit).value();
      assert(slot.drop(next)); assert(audit.constructed == 2 && audit.destroyed == 2); }
    for (int i = 0; i < 300; ++i) {
        Audit audit; Slot slot;
        auto h = slot.emplace(i, audit).value(); auto r = slot.begin(h).value();
        std::atomic<bool> go{false};
        auto wait = [&]{ while (!go.load()) std::this_thread::yield(); };
        std::thread owner([&]{ wait(); assert(slot.drop(h)); });
        std::thread reader([&]{ wait(); assert(slot.read(r) == i); assert(slot.end(r)); });
        go = true; owner.join(); reader.join();
        assert(audit.destroyed == 1);
        auto next = slot.emplace(i+1, audit).value();
        assert(!slot.drop(h)); assert(!slot.end(r)); assert(slot.drop(next));
        assert(audit.constructed == 2 && audit.destroyed == 2);
    }
    std::puts("PASS: 2 deterministic scenarios + 300 concurrent finalization trials; HOST_ONLY");
}
