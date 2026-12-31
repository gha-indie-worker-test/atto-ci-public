#pragma once
#include <cstddef>
#include <cstdint>
#include <limits>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <variant>
#include <vector>

namespace atto::queue_reference {
// Serialized, trusted host reference. No task/actor transfer or async ABI.
using Value = std::variant<std::int64_t, bool, std::string>;
enum class Kind : std::size_t { integer, boolean, string };
enum class Status { admitted, full, cancelled, stale_ticket, ticket_used,
    wrong_queue, wrong_type, value, empty, closed_drained };
struct Result { Status status; std::optional<Value> value; };
class Queue final {
    struct Identity {};
    enum class Phase { issued, cancelled, settled };
    struct State { std::shared_ptr<const Identity> owner; Phase phase; };
public:
    class Ticket {
        std::shared_ptr<State> state_;
        explicit Ticket(std::shared_ptr<State> state) : state_(std::move(state)) {}
        friend class Queue;
    public:
        Ticket() = default;
        bool cancel() const noexcept {
            if (!state_ || state_->phase != Phase::issued) return false;
            state_->phase = Phase::cancelled;
            return true;
        }
        bool settled() const noexcept { return state_ && state_->phase != Phase::issued; }
    };
private:
    const std::shared_ptr<const Identity> identity_ = std::make_shared<Identity>();
    const Kind kind_;
    std::vector<std::optional<Value>> ring_;
    std::size_t head_ = 0, size_ = 0;
    bool closed_ = false;
    static std::size_t checked_capacity(std::size_t capacity) {
        if (capacity == 0 || capacity > 65536) throw std::invalid_argument("reference capacity");
        return capacity;
    }
public:
    Queue(Kind kind, std::size_t capacity) : kind_(kind), ring_(checked_capacity(capacity)) {
        if (static_cast<std::size_t>(kind) > 2) throw std::invalid_argument("queue kind");
    }
    Queue(const Queue&) = delete;
    Queue& operator=(const Queue&) = delete;
    Queue(Queue&&) = delete;
    Queue& operator=(Queue&&) = delete;
    std::optional<Ticket> issue() {
        if (closed_) return std::nullopt;
        return Ticket(std::make_shared<State>(State{identity_, Phase::issued}));
    }
    bool close() noexcept { if (closed_) return false; closed_ = true; return true; }
    std::size_t size() const noexcept { return size_; }
    bool closed() const noexcept { return closed_; }
    Result push(Value value, const Ticket& ticket) {
        // Payload category is validated before touching a ticket (Java wrapper order).
        if (value.index() != static_cast<std::size_t>(kind_)) return {Status::wrong_type, std::move(value)};
        auto t = ticket.state_;
        if (!t || t->owner != identity_) return {Status::wrong_queue, std::move(value)};
        if (closed_) {
            if (t->phase == Phase::issued) t->phase = Phase::settled;
            return {Status::stale_ticket, std::move(value)};
        }
        if (t->phase == Phase::cancelled) return {Status::cancelled, std::move(value)};
        if (t->phase == Phase::settled) return {Status::ticket_used, std::move(value)};
        t->phase = Phase::settled;
        if (size_ == ring_.size()) return {Status::full, std::move(value)};
        ring_[(head_ + size_) % ring_.size()].emplace(std::move(value));
        ++size_;
        return {Status::admitted, std::nullopt};
    }
    Result pop() {
        if (size_ == 0) return {closed_ ? Status::closed_drained : Status::empty, std::nullopt};
        auto value = std::move(ring_[head_]);
        ring_[head_].reset();
        head_ = (head_ + 1) % ring_.size();
        --size_;
        return {Status::value, std::move(value)};
    }
};
}
