#pragma once
// One event-sourced durable actor: recovery, and one command at a time.
// The program is LLVM code from `atto-llvm --event-sourced-actor-v1`.
//
// Machine never blocks. It says what storage must do, as a Job, and continues with the
// Outcome. perform() does the Job, and it blocks until the data is on disk.
// EventSourcedServiceV1.hpp runs the two on different pools of the actor runtime.
// Actor calls one after the other, for hosts that may block.
#include "EventSourcedStorageV1.hpp"

#include <functional>
#include <variant>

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

/// Work for storage. It holds copies only, so another thread can do it.
struct Job {
    enum class Kind { Open, Page, Command } kind;
    Stream id;
    std::int64_t epoch;
    /// The version that the actor has now.
    std::int64_t version = 0;
    // For a command. Without events it is only looked up.
    std::string operation;
    Bytes identity;
    std::int64_t schema = 0;
    /// Set if this event type is not stored yet.
    std::optional<std::string> new_type;
    std::vector<Bytes> events;
    Bytes result;
};
struct Outcome {
    /// Empty if the job worked.
    std::string error;
    /// The error came while writing, so the command can still be on disk.
    bool wrote = false;
    Head head;
    Page page;
    /// The stored command, which can be from an earlier attempt.
    std::optional<Receipt> receipt;
};

/// Blocks until the work is on disk. Never throws Error.
inline Outcome perform(Store& store, const Job& job, const Probe& probe = {}) {
    Outcome out;
    try {
        if (job.kind == Job::Kind::Open) {
            store.grant_epoch(job.id.actor, job.epoch);
            out.head = store.load_head(job.id, job.epoch);
            return out;
        }
        if (job.kind == Job::Kind::Page) {
            out.page = store.load_page(job.id, job.epoch, job.version);
            return out;
        }
        out.receipt = store.find(job.id, job.epoch, job.operation, job.identity);
        if (out.receipt || job.events.empty()) return out;
        out.wrote = true;
        if (job.new_type) store.add_event_type(job.id, job.epoch, job.schema, *job.new_type);
        if (probe) probe("before-append", job.operation);
        out.receipt = store.append(job.id, job.epoch, job.operation, job.version, job.schema, job.identity, job.events, job.result);
        if (probe) probe("after-commit", job.operation);
    } catch (const Error& error) { out.error = error.what(); }
    return out;
}

/// The actor without its storage. Call it from one thread at a time, and finish each
/// Job before the next call.
class Machine {
public:
    Machine(const Program& program, std::string tenant, std::string entity, std::int64_t epoch)
        : program_(program), id_{std::move(tenant), std::move(entity), program.slot}, epoch_(epoch),
          state_type_(program.state_type), command_type_(program.command_type), event_type_(program.event_type),
          next_(state_type_.width()) {
        if (program.version != 1) fail("UNSUPPORTED_PROGRAM");
        const Digest type = sha256(std::string_view(program.state_type));
        trailer_.assign(type.begin(), type.end());
        trailer_.insert(trailer_.end(), program.replay_rules, program.replay_rules + 32);
    }

    /// The first job. Then call recover() with each outcome until it returns no job.
    Job open() const { return job(Job::Kind::Open); }

    /// Throws Error if the actor cannot start.
    std::optional<Job> recover(Outcome outcome) {
        if (!outcome.error.empty()) fail(outcome.error);
        if (!opened_) {
            opened_ = true;
            choose_schema(outcome.head);
            if (outcome.head.last && starts_from(outcome.head.last->result)) {
                const Bytes& result = outcome.head.last->result;
                state_ = state_type_.decode(Bytes(result.begin(), result.end() - static_cast<std::ptrdiff_t>(trailer_.size())));
                version_ = outcome.head.version;
                return std::nullopt;
            }
            check(program_.initial(next_.data()));
            state_ = state_type_.decode(state_type_.encode(next_.data()));
            return job(Job::Kind::Page);
        }
        for (const Event& event : outcome.page.events) {
            state_ = applied(state_, event.payload);
            version_ = event.version;
            ++replayed_;
        }
        if (version_ == outcome.page.head) return std::nullopt;
        return job(Job::Kind::Page);
    }

    std::int64_t version() const { return version_; }
    const Bytes& state() const { return state_.bytes; }
    /// How many events the start applied. It is 0 after a start from stored state.
    std::int64_t replayed() const { return replayed_; }

    /// Decides one command. The reply comes now if storage is not needed, and from
    /// finish() otherwise. The state changes only in finish().
    std::variant<Reply, Job> begin(const std::string& operation, Bytes encoded) {
        if (!stopped_.empty()) return Reply{Status::Unavailable, 0, false, {}, stopped_};
        Value command;
        Job job = this->job(Job::Kind::Command);
        job.operation = operation;
        try {
            command = command_type_.decode(std::move(encoded));
            job.identity = command_type_.identity(command.cells.data());
        } catch (const Error& error) { return Reply{Status::Refused, 0, false, {}, std::string("INVALID_COMMAND: ") + error.what()}; }
        // An earlier attempt of this command wins over this decision. Deciding has no
        // effects, so it can come before the lookup, and storage is asked only once.
        candidate_ = Value();
        undecided_ = decide(command, job);
        return job;
    }

    Reply finish(Outcome outcome) {
        const std::string& code = outcome.error;
        if (!code.empty()) {
            // A failed commit can still have reached the disk.
            if (outcome.wrote) return stop(Status::OutcomeUnknown, code);
            // The lookup wrote nothing, so only a fence or a broken store stops the actor.
            if (code == "OP_ID_CONFLICT") return {Status::Conflict, 0, false, {}, code};
            if (code == "INVALID_IDENTITY") return {Status::Refused, 0, false, {}, "INVALID_OPERATION_ID"};
            return stop(code == "STALE_EPOCH" ? Status::Stale : Status::Unavailable, code);
        }
        if (outcome.wrote) {
            schema_stored_ = true;
            state_ = std::move(candidate_);
            version_ = outcome.receipt->last_version;
        }
        if (outcome.receipt) return committed(*outcome.receipt);
        if (undecided_->status == Status::Unavailable) stopped_ = undecided_->detail;
        return std::move(*undecided_);
    }

    /// Accepts no more commands.
    Reply stop(Status status, const std::string& code) {
        stopped_ = code;
        return {status, 0, false, {}, code};
    }

private:
    Job job(Job::Kind kind) const {
        Job out;
        out.kind = kind;
        out.id = id_;
        out.epoch = epoch_;
        out.version = version_;
        return out;
    }

    /// Fills in what to store, or returns the reply of a command that stores nothing.
    std::optional<Reply> decide(const Value& command, Job& job) {
        // Room for the most events, which one actor needs only during this call.
        thread_local std::vector<Cell> produced;
        produced.assign(static_cast<std::size_t>(MAX_EVENTS) * event_type_.width() + 2, Cell{0, nullptr});
        try {
            std::int64_t count = 0;
            const int code = program_.decide(state_.cells.data(), command.cells.data(), produced.data(), &count);
            if (code == 3)
                return Reply{Status::Refused, 0, false, {}, std::string(produced[1].number ? produced[1].text : "", static_cast<std::size_t>(produced[1].number))};
            check(code);
            if (count == 0) return Reply{Status::NoChange, 0, false, {}, ""};
            if (count < 0 || count > MAX_EVENTS) fail("INVALID_PROGRAM");
            std::vector<Bytes> events;
            for (std::int64_t i = 0; i < count; ++i)
                events.push_back(event_type_.encode(produced.data() + static_cast<std::size_t>(i) * event_type_.width()));
            // Apply before storing: an event that overflows here would also overflow
            // on every replay, and the actor could never start again.
            for (const Bytes& event : events) candidate_ = applied(candidate_.cells.empty() ? state_ : candidate_, event);
            job.result = candidate_.bytes;
            job.result.insert(job.result.end(), trailer_.begin(), trailer_.end());
            std::size_t bytes = job.identity.size() + job.result.size();
            for (const Bytes& event : events) bytes += event.size();
            if (bytes > MAX_BYTES) fail("TOO_LARGE");
            job.events = std::move(events);
            job.schema = schema_;
            if (!schema_stored_) job.new_type = event_type_.text();
            return std::nullopt;
        } catch (const Error& error) {
            const std::string code = error.what();
            const bool refused = code == "ArithmeticOverflowError" || code == "TOO_LARGE";
            return Reply{refused ? Status::Refused : Status::Unavailable, 0, false, {}, code};
        }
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

    const Program& program_;
    Stream id_;
    std::int64_t epoch_;
    Type state_type_, command_type_, event_type_;
    Bytes trailer_;  // Digests of the state type and the replay rules.
    std::vector<Cell> next_;
    Value state_, candidate_;
    std::optional<Reply> undecided_;
    std::int64_t version_ = 0, replayed_ = 0, schema_ = 0;
    bool opened_ = false, schema_stored_ = false;
    std::string stopped_;
};

/// Runs a Machine and its storage on the calling thread. Every call blocks.
class Actor {
public:
    /// Takes ownership with an epoch that the host made higher than every earlier
    /// one, and recovers the state. It throws Error if that is not possible.
    Actor(Store& store, const Program& program, std::string entity, std::int64_t epoch, Probe probe = {})
        : store_(store), probe_(std::move(probe)), machine_(program, store.tenant(), std::move(entity), epoch) {
        for (std::optional<Job> job = machine_.open(); job;) job = machine_.recover(perform(store_, *job));
    }

    std::int64_t version() const { return machine_.version(); }
    const Bytes& state() const { return machine_.state(); }
    std::int64_t replayed() const { return machine_.replayed(); }

    /// Retry with the same operation ID and the same command. The command is encoded.
    Reply submit(const std::string& operation, Bytes encoded) {
        auto step = machine_.begin(operation, std::move(encoded));
        if (auto* reply = std::get_if<Reply>(&step)) return std::move(*reply);
        return machine_.finish(perform(store_, std::get<Job>(step), probe_));
    }

private:
    Store& store_;
    Probe probe_;
    Machine machine_;
};
}  // namespace atto::event_sourced_v1
