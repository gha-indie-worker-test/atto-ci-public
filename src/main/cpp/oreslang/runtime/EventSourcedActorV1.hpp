#pragma once
// Owns one event-sourced durable actor: recovery, and one command at a time.
// The program is LLVM code from `atto-llvm --event-sourced-actor-v1`.
// Calls block until the data is on disk, so do not make them on an actor's thread.
#include "EventSourcedStorageV1.hpp"

#include <functional>

namespace atto::event_sourced_v1 {
/// What the compiler exports as `atto_event_sourced_program_v1`. Functions return 0,
/// 1 for an int overflow, 2 for an unknown case, and decide returns 3 to refuse.
struct Program {
    std::int64_t version;
    const char *slot, *state_type, *command_type, *event_type;
    const std::uint8_t* replay_rules;
    std::int32_t (*initial)(Cell* state);
    std::int32_t (*decide)(const Cell* state, const Cell* command, Cell* events_or_reason, std::int64_t* count);
    std::int32_t (*apply_event)(const Cell* state, const Cell* event, Cell* next);
};

enum class Status { Committed, NoChange, Refused, Conflict, Stale, OutcomeUnknown, Unavailable };

struct Reply {
    Status status;
    std::int64_t version = 0;
    bool duplicate = false;
    /// The encoded state after the command, if there is one.
    std::optional<Bytes> state;
    std::string detail;
};

/// Called just before and just after a command is stored. For tests.
using Probe = std::function<void(const char* when, const std::string& operation)>;

class Actor {
public:
    /// Takes ownership with an epoch that the host made higher than every earlier
    /// one, and recovers the state. It throws Error if that is not possible.
    Actor(Store& store, const Program& program, std::string entity, std::int64_t epoch, Probe probe = {})
        : store_(store), program_(program), id_{store.tenant(), std::move(entity), program.slot}, epoch_(epoch), probe_(std::move(probe)),
          state_type_(program.state_type), command_type_(program.command_type), event_type_(program.event_type),
          next_(state_type_.width()), produced_(static_cast<std::size_t>(MAX_EVENTS) * event_type_.width()) {
        if (program.version != 1) fail("UNSUPPORTED_PROGRAM");
        const Digest type = sha256(std::string_view(program.state_type));
        trailer_.assign(type.begin(), type.end());
        trailer_.insert(trailer_.end(), program.replay_rules, program.replay_rules + 32);
        store_.grant_epoch(id_.actor, epoch_);
        const Head head = store_.load_head(id_, epoch_);
        choose_schema(head);
        if (head.last && starts_from(head.last->result)) {
            const Bytes& result = head.last->result;
            state_ = state_type_.decode(Bytes(result.begin(), result.end() - static_cast<std::ptrdiff_t>(trailer_.size())));
            version_ = head.version;
        } else replay();
    }

    std::int64_t version() const { return version_; }
    const Bytes& state() const { return state_.bytes; }
    /// How many events the start applied. It is 0 after a start from stored state.
    std::int64_t replayed() const { return replayed_; }

    /// Retry with the same operation ID and the same command. The command is encoded.
    Reply submit(const std::string& operation, Bytes encoded) {
        if (!stopped_.empty()) return {Status::Unavailable, 0, false, {}, stopped_};
        Value command;
        Bytes identity;
        try {
            command = command_type_.decode(std::move(encoded));
            identity = command_type_.identity(command.cells.data());
        }
        catch (const Error& error) { return {Status::Refused, 0, false, {}, std::string("INVALID_COMMAND: ") + error.what()}; }
        std::optional<Receipt> earlier;
        try { earlier = store_.find(id_, epoch_, operation, identity); }
        catch (const Error& error) {
            // The lookup wrote nothing, so only a fence or a broken store stops the actor.
            const std::string code = error.what();
            if (code == "OP_ID_CONFLICT") return {Status::Conflict, 0, false, {}, code};
            if (code == "INVALID_IDENTITY") return {Status::Refused, 0, false, {}, "INVALID_OPERATION_ID"};
            return stop(code == "STALE_EPOCH" ? Status::Stale : Status::Unavailable, code);
        }
        if (earlier) return committed(*earlier);
        return decide(operation, command, identity);
    }

private:
    Reply decide(const std::string& operation, const Value& command, const Bytes& identity) {
        std::vector<Bytes> events;
        Value candidate;
        Bytes result;
        try {
            std::int64_t count = 0;
            const int code = program_.decide(state_.cells.data(), command.cells.data(), produced_.data(), &count);
            if (code == 3)
                return {Status::Refused, 0, false, {}, std::string(produced_[1].number ? produced_[1].text : "", static_cast<std::size_t>(produced_[1].number))};
            check(code);
            if (count == 0) return {Status::NoChange, 0, false, {}, ""};
            if (count < 0 || count > MAX_EVENTS) fail("INVALID_PROGRAM");
            for (std::int64_t i = 0; i < count; ++i)
                events.push_back(event_type_.encode(produced_.data() + static_cast<std::size_t>(i) * event_type_.width()));
            // Apply before storing: an event that overflows here would also overflow
            // on every replay, and the actor could never start again.
            for (const Bytes& event : events) candidate = applied(candidate.cells.empty() ? state_ : candidate, event);
            result = candidate.bytes;
            result.insert(result.end(), trailer_.begin(), trailer_.end());
            std::size_t bytes = identity.size() + result.size();
            for (const Bytes& event : events) bytes += event.size();
            if (bytes > MAX_BYTES) fail("TOO_LARGE");
        } catch (const Error& error) {
            const std::string code = error.what();
            if (code == "ArithmeticOverflowError" || code == "TOO_LARGE") return {Status::Refused, 0, false, {}, code};
            return stop(Status::Unavailable, code);
        }
        Receipt receipt;
        try {
            if (!schema_stored_) {
                store_.add_event_type(id_, epoch_, schema_, event_type_.text());
                schema_stored_ = true;
            }
            if (probe_) probe_("before-append", operation);
            receipt = store_.append(id_, epoch_, operation, version_, schema_, identity, events, result);
        } catch (const Error& error) {
            // The failure can come from a commit that still reached the disk.
            return stop(Status::OutcomeUnknown, error.what());
        }
        if (probe_) probe_("after-commit", operation);
        state_ = std::move(candidate);
        version_ = receipt.last_version;
        return committed(receipt);
    }

    static void check(int code) {
        if (code == 1) fail("ArithmeticOverflowError");
        if (code != 0) fail("UNKNOWN_CASE");
    }

    Value applied(const Value& state, const Bytes& event) {
        const Value value = event_type_.decode(event);
        check(program_.apply_event(state.cells.data(), value.cells.data(), next_.data()));
        // The result points into its inputs, so copy it out before they go away.
        return state_type_.decode(state_type_.encode(next_.data()));
    }

    /// Old events must keep their meaning, so an event type can only gain cases at the end.
    void choose_schema(const Head& head) {
        std::vector<std::string> types = head.event_types;
        // Streams from before types were recorded hold int events with schema 1.
        if (types.empty() && head.version > 0) types.emplace_back("int");
        for (std::size_t i = 0; i < types.size(); ++i)
            if (types[i] == event_type_.text()) {
                schema_ = static_cast<std::int64_t>(i) + 1;
                schema_stored_ = true;
                return;
            }
        if (!types.empty() && !event_type_.extends(Type(types.back()))) fail("EVENT_TYPE_CHANGED");
        schema_ = static_cast<std::int64_t>(types.size()) + 1;
    }

    bool starts_from(const Bytes& result) const {
        return result.size() > trailer_.size() &&
               std::equal(trailer_.begin(), trailer_.end(), result.end() - static_cast<std::ptrdiff_t>(trailer_.size()));
    }

    void replay() {
        check(program_.initial(next_.data()));
        state_ = state_type_.decode(state_type_.encode(next_.data()));
        for (;;) {
            const Page page = store_.load_page(id_, epoch_, version_);
            for (const Event& event : page.events) {
                state_ = applied(state_, event.payload);
                version_ = event.version;
                ++replayed_;
            }
            if (version_ == page.head) return;
        }
    }

    Reply committed(const Receipt& receipt) const {
        const Bytes& result = receipt.result;
        std::optional<std::size_t> size;
        if (result.size() > trailer_.size() && std::equal(trailer_.begin(), trailer_.begin() + 32, result.end() - 64))
            size = result.size() - 64;
        // Results from before types were recorded hold an int, and later also the rules.
        else if (state_type_.text() == "int" && (result.size() == 8 || result.size() == 40)) size = 8;
        Reply reply{Status::Committed, receipt.last_version, receipt.duplicate, {}, size ? "" : "STATE_TYPE_CHANGED"};
        if (size) reply.state = Bytes(result.begin(), result.begin() + static_cast<std::ptrdiff_t>(*size));
        return reply;
    }

    Reply stop(Status status, const std::string& code) {
        stopped_ = code;
        return {status, 0, false, {}, code};
    }

    Store& store_;
    const Program& program_;
    Stream id_;
    std::int64_t epoch_;
    Probe probe_;
    Type state_type_, command_type_, event_type_;
    Bytes trailer_;  // Digests of the state type and the replay rules.
    std::vector<Cell> next_, produced_;
    Value state_;
    std::int64_t version_ = 0, replayed_ = 0, schema_ = 0;
    bool schema_stored_ = false;
    std::string stopped_;
};
}  // namespace atto::event_sourced_v1
