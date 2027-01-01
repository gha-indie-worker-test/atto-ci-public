#pragma once
// The stored format of event-sourced actors, shared with every Atto compiler.
// It follows "Event-sourced actor storage v1" in atto-spec. Do not change what it
// writes: atto-source.java reads and writes the same files.
// This is trusted host code. All calls block, and a Store has one user at a time.
#include <sqlite3.h>

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <type_traits>
#include <utility>
#include <vector>

namespace atto::event_sourced_v1 {
using Bytes = std::vector<std::uint8_t>;
using Digest = std::array<std::uint8_t, 32>;

inline constexpr std::size_t MAX_BYTES = 1u << 20;
inline constexpr std::int64_t MAX_EVENTS = 256;
inline constexpr std::int64_t MAX_EVENT_TYPES = 1024;
inline constexpr std::size_t MAX_PAGE_EVENTS = 65536;
inline constexpr std::size_t MAX_PAGE_BYTES = 64u << 20;

/// The message is a code such as STALE_EPOCH.
struct Error : std::runtime_error {
    using std::runtime_error::runtime_error;
};
[[noreturn]] inline void fail(const std::string& code) { throw Error(code); }

inline void put32(Bytes& out, std::uint64_t n) {
    if (n > UINT32_MAX) fail("TOO_LARGE");
    for (int shift = 24; shift >= 0; shift -= 8) out.push_back(static_cast<std::uint8_t>(n >> shift));
}
inline void put64(Bytes& out, std::uint64_t n) {
    for (int shift = 56; shift >= 0; shift -= 8) out.push_back(static_cast<std::uint8_t>(n >> shift));
}
template <class Text> void put_prefixed(Bytes& out, const Text& bytes) {
    put32(out, bytes.size());
    out.insert(out.end(), bytes.begin(), bytes.end());
}

template <class Text> Digest sha256(const Text& input) {
    static constexpr std::uint32_t K[64] = {
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
    std::uint32_t h[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
    Bytes data(input.begin(), input.end());
    const std::uint64_t bits = static_cast<std::uint64_t>(data.size()) * 8;
    data.push_back(0x80);
    while (data.size() % 64 != 56) data.push_back(0);
    put64(data, bits);
    const auto turn = [](std::uint32_t x, int n) { return (x >> n) | (x << (32 - n)); };
    for (std::size_t at = 0; at < data.size(); at += 64) {
        std::uint32_t w[64], s[8];
        for (std::size_t i = 0; i < 16; ++i)
            w[i] = static_cast<std::uint32_t>(data[at + 4 * i]) << 24 | static_cast<std::uint32_t>(data[at + 4 * i + 1]) << 16 |
                   static_cast<std::uint32_t>(data[at + 4 * i + 2]) << 8 | data[at + 4 * i + 3];
        for (int i = 16; i < 64; ++i)
            w[i] = w[i - 16] + w[i - 7] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ (w[i - 15] >> 3)) +
                   (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ (w[i - 2] >> 10));
        std::memcpy(s, h, sizeof s);
        for (int i = 0; i < 64; ++i) {
            const std::uint32_t a = s[7] + (turn(s[4], 6) ^ turn(s[4], 11) ^ turn(s[4], 25)) + ((s[4] & s[5]) ^ (~s[4] & s[6])) + K[i] + w[i];
            const std::uint32_t b = (turn(s[0], 2) ^ turn(s[0], 13) ^ turn(s[0], 22)) + ((s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]));
            std::memmove(s + 1, s, 7 * sizeof *s);
            s[4] += a;
            s[0] = a + b;
        }
        for (int i = 0; i < 8; ++i) h[i] += s[i];
    }
    Digest out{};
    for (std::size_t i = 0; i < 32; ++i) out[i] = static_cast<std::uint8_t>(h[i / 4] >> (24 - 8 * (i % 4)));
    return out;
}
template <class Text> std::string hex(const Text& bytes) {
    std::string out;
    for (const std::uint8_t b : bytes) {
        out += "0123456789abcdef"[b >> 4];
        out += "0123456789abcdef"[b & 15];
    }
    return out;
}

/// One number or piece of text. Compiled actors use the same layout. A bool is 0 or
/// 1, and a string has its length in `number`. The text is not owned.
struct Cell {
    std::int64_t number;
    const char* text;
};

/// A row of cells and the encoded value that their text points into.
/// It can move but not copy, because a copy would point into the original.
struct Value {
    Bytes bytes;
    std::vector<Cell> cells;
    Value() = default;
    Value(Bytes encoded, std::size_t width) : bytes(std::move(encoded)), cells(width, Cell{0, nullptr}) {}
    Value(Value&&) = default;
    Value& operator=(Value&&) = default;
};

inline bool is_utf8(std::string_view s) {
    for (std::size_t i = 0; i < s.size();) {
        const auto byte = [&](std::size_t at) { return at < s.size() ? static_cast<std::uint8_t>(s[at]) : 0u; };
        const std::uint32_t first = byte(i);
        if (first < 0x80) { ++i; continue; }
        const std::size_t length = first >= 0xF0 ? 4 : first >= 0xE0 ? 3 : 2;
        if (first < 0xC2 || first > 0xF4) return false;
        std::uint32_t point = first & (0x7Fu >> length);
        for (std::size_t j = 1; j < length; ++j) {
            if ((byte(i + j) & 0xC0) != 0x80) return false;
            point = point << 6 | (byte(i + j) & 0x3F);
        }
        if ((length == 3 && point < 0x800) || (length == 4 && point < 0x10000) || point > 0x10FFFF ||
            (point >= 0xD800 && point <= 0xDFFF)) return false;
        i += length;
    }
    return true;
}

/// A type in its stored text form, such as "record\nbalance:int,closed:bool\n".
class Type {
public:
    enum class Kind { Int, Bool, Text };
    struct Case {
        std::string name;
        std::vector<std::pair<std::string, Kind>> fields;
    };

    explicit Type(std::string stored) : text_(std::move(stored)) {
        std::string_view rest = text_;
        if (const auto kind = scalar(rest)) { cases_ = {{"", {{"", *kind}}}}; return; }
        const auto line = [&] {
            const auto end = rest.find('\n');
            if (end == rest.npos) bad();
            const auto found = rest.substr(0, end);
            rest.remove_prefix(end + 1);
            return found;
        };
        const auto form = line();
        if (form == "record") {
            form_ = Form::Record;
            cases_.push_back({"", fields(line())});
        } else if (form == "enum") {
            form_ = Form::Enum;
            do {
                const auto one = line();
                const auto open = one.find('{');
                if (open == one.npos || one.back() != '}' || !is_name(one.substr(0, open)) || cases_.size() == 256) bad();
                const auto inside = one.substr(open + 1, one.size() - open - 2);
                for (const auto& other : cases_) if (other.name == one.substr(0, open)) bad();
                cases_.push_back({std::string(one.substr(0, open)), inside.empty() ? decltype(Case::fields){} : fields(inside)});
            } while (!rest.empty());
        } else bad();
        if (!rest.empty()) bad();
    }

    const std::string& text() const { return text_; }
    const std::vector<Case>& cases() const { return cases_; }
    /// Cells that can hold any value. The compiler computes the same number.
    std::size_t width() const {
        std::size_t most = 0;
        for (const auto& one : cases_) most = std::max(most, one.fields.size());
        return most + 1;
    }
    /// True if this enum only adds cases after the older one's.
    bool extends(const Type& older) const {
        return text_ == older.text_ ||
               (form_ == Form::Enum && older.form_ == Form::Enum && text_.compare(0, older.text_.size(), older.text_) == 0);
    }

    /// Fails unless the bytes are exactly one value in its only encoding.
    Value decode(Bytes bytes) const {
        Value value(std::move(bytes), width());
        std::size_t at = 0;
        const auto take = [&](std::size_t count) {
            if (count > value.bytes.size() - at) fail("CORRUPT_VALUE");
            std::uint64_t n = 0;
            for (std::size_t i = 0; i < count; ++i) n = n << 8 | value.bytes[at++];
            return n;
        };
        const std::uint64_t position = form_ == Form::Enum ? take(4) : 1;
        if (position < 1 || position > cases_.size()) fail("UNKNOWN_CASE");
        value.cells[0].number = static_cast<std::int64_t>(position);
        std::size_t next = 1;
        for (const auto& field : cases_[position - 1].fields) {
            Cell& cell = value.cells[next++];
            if (field.second == Kind::Int) cell.number = static_cast<std::int64_t>(take(8));
            else if (field.second == Kind::Bool) {
                cell.number = static_cast<std::int64_t>(take(1));
                if (cell.number > 1) fail("CORRUPT_VALUE");
            } else {
                const std::uint64_t length = take(4);
                if (length > value.bytes.size() - at) fail("CORRUPT_VALUE");
                cell = {static_cast<std::int64_t>(length), reinterpret_cast<const char*>(value.bytes.data() + at)};
                if (!is_utf8({cell.text, static_cast<std::size_t>(length)})) fail("CORRUPT_VALUE");
                at += length;
            }
        }
        if (at != value.bytes.size()) fail("CORRUPT_VALUE");
        return value;
    }

    Bytes encode(const Cell* cells) const {
        Bytes out;
        if (form_ == Form::Enum) put32(out, static_cast<std::uint64_t>(cells[0].number));
        put_fields(out, cells);
        return out;
    }

    /// The bytes that identify a command. They name the case and its fields, so a
    /// changed command type cannot match an old command.
    Bytes identity(const Cell* cells) const {
        if (text_ == "int") return encode(cells);
        Bytes out;
        if (form_ == Form::Scalar) put_prefixed(out, text_);
        else {
            const Case& one = case_of(cells);
            std::string shape = (form_ == Form::Enum ? "enum " : "record ") + one.name + "{";
            for (const auto& field : one.fields) shape += field.first + ":" + name(field.second) + ",";
            put_prefixed(out, shape + "}");
        }
        put_fields(out, cells);
        return out;
    }

private:
    enum class Form { Scalar, Record, Enum };

    [[noreturn]] static void bad() { fail("UNSUPPORTED_TYPE"); }
    static const char* name(Kind kind) { return kind == Kind::Int ? "int" : kind == Kind::Bool ? "bool" : "string"; }
    static std::optional<Kind> scalar(std::string_view word) {
        for (const Kind kind : {Kind::Int, Kind::Bool, Kind::Text}) if (word == name(kind)) return kind;
        return std::nullopt;
    }
    static bool is_name(std::string_view s) {
        if (s.empty() || (s[0] >= '0' && s[0] <= '9')) return false;
        for (const char c : s)
            if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_')) return false;
        return true;
    }
    static decltype(Case::fields) fields(std::string_view list) {
        decltype(Case::fields) out;
        for (bool more = true; more;) {
            const auto comma = list.find(',');
            more = comma != list.npos;
            const auto field = list.substr(0, comma);
            if (more) list.remove_prefix(comma + 1);
            const auto colon = field.find(':');
            if (colon == field.npos || !is_name(field.substr(0, colon)) || out.size() == 64) bad();
            const auto kind = scalar(field.substr(colon + 1));
            if (!kind) bad();
            for (const auto& other : out) if (other.first == field.substr(0, colon)) bad();
            out.emplace_back(field.substr(0, colon), *kind);
        }
        return out;
    }
    const Case& case_of(const Cell* cells) const {
        const std::int64_t position = cells[0].number;
        if (position < 1 || static_cast<std::uint64_t>(position) > cases_.size()) fail("UNKNOWN_CASE");
        return cases_[static_cast<std::size_t>(position - 1)];
    }
    void put_fields(Bytes& out, const Cell* cells) const {
        const Cell* cell = cells;
        for (const auto& field : case_of(cells).fields) {
            ++cell;
            if (field.second == Kind::Int) put64(out, static_cast<std::uint64_t>(cell->number));
            else if (field.second == Kind::Bool) out.push_back(cell->number != 0);
            else put_prefixed(out, std::string_view(cell->number ? cell->text : "", static_cast<std::size_t>(cell->number)));
            if (out.size() > MAX_BYTES) fail("TOO_LARGE");
        }
    }

    std::string text_;
    Form form_ = Form::Scalar;
    std::vector<Case> cases_;
};

struct Stream {
    std::string tenant, actor, slot;
};
struct Receipt {
    std::int64_t first_version, last_version;
    Bytes result;
    bool duplicate;
};
struct Event {
    std::int64_t version, schema;
    std::string operation;
    Bytes payload;
};
/// The newest version, the command that wrote it, and the event types so far.
struct Head {
    std::int64_t version = 0;
    std::optional<Receipt> last;
    std::vector<std::string> event_types;
};
/// Events in order. `head` is the newest version, so ask again until they reach it.
struct Page {
    std::int64_t head = 0;
    std::vector<Event> events;
};

class Store {
public:
    Store(const std::string& file, std::string tenant) : tenant_(std::move(tenant)) {
        identity(tenant_);
        if (file.empty() || file[0] != '/' || file.find('\0') != file.npos) fail("INVALID_PATH");
        if (sqlite3_open_v2(file.c_str(), &db_, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nullptr) != SQLITE_OK) {
            sqlite3_close(db_);
            fail("SQLITE_OPEN_FAILED");
        }
        try {
            check(sqlite3_busy_timeout(db_, 5000));
            run("PRAGMA journal_mode=WAL");
            run("PRAGMA synchronous=FULL");
            Query mode(db_, "PRAGMA journal_mode"), sync(db_, "PRAGMA synchronous");
            if (!mode.row() || mode.text(0) != "wal" || !sync.row() || sync.number(0) != 2) fail("SQLITE_NOT_DURABLE");
            for (const char* sql : SCHEMA) run(sql);
        } catch (...) {
            sqlite3_close(db_);
            throw;
        }
    }
    ~Store() { sqlite3_close(db_); }
    Store(const Store&) = delete;
    Store& operator=(const Store&) = delete;

    const std::string& tenant() const { return tenant_; }

    /// Takes ownership. After this, owners with a lower epoch can neither read nor write.
    void grant_epoch(const std::string& actor, std::int64_t epoch) {
        identity(actor);
        if (epoch < 1) fail("INVALID_EPOCH");
        transaction([&] {
            if (this->epoch(actor) > epoch) fail("STALE_EPOCH");
            write(Query(db_, "INSERT INTO fences VALUES(?,?,?) ON CONFLICT(tenant,actor) DO UPDATE SET epoch=excluded.epoch")
                      .bind(tenant_).bind(actor).bind(epoch));
            if (this->epoch(actor) != epoch) fail("DURABLE_WRITE_MISMATCH");
        });
    }

    /// Checks only the newest command, so the cost does not grow with the stream.
    Head load_head(const Stream& id, std::int64_t epoch) {
        return fenced(id, epoch, [&] {
            Head out;
            out.version = head(id);
            if (out.version > 0) {
                Query q(db_, "SELECT op_id FROM command_v2_events WHERE tenant=? AND actor=? AND slot=? AND version=?");
                if (!q.bind(id).bind(out.version).row()) fail("JOURNAL_GAP");
                auto proof = lookup(id, q.text(0), nullptr);
                if (!proof || proof->receipt.last_version != out.version) fail("UNINDEXED_JOURNAL");
                out.last = std::move(proof->receipt);
            }
            out.event_types = event_types(id);
            return out;
        });
    }

    /// Stores the type of events with the next schema number. It never changes.
    void add_event_type(const Stream& id, std::int64_t epoch, std::int64_t schema, const std::string& type) {
        fenced(id, epoch, [&] {
            if (type.empty() || type.size() > MAX_BYTES || schema > MAX_EVENT_TYPES) fail("INVALID_EVENT_TYPE");
            if (static_cast<std::int64_t>(event_types(id).size()) + 1 != schema) fail("EVENT_TYPE_CONFLICT");
            write(Query(db_, "INSERT INTO command_v2_event_types VALUES(?,?,?,?,?)").bind(id).bind(schema).bind(type));
            return 0;
        });
    }

    /// The checked events after a version, up to a limit.
    Page load_page(const Stream& id, std::int64_t epoch, std::int64_t after) {
        return fenced(id, epoch, [&] {
            Page page;
            page.head = head(id);
            if (after < 0 || after > page.head) fail("INVALID_REPLAY_POSITION");
            Query q(db_, "SELECT e.version,e.op_id,e.schema,length(e.payload),e.payload,d.digest FROM command_v2_events e "
                         "LEFT JOIN command_v2_event_digests d ON d.tenant=e.tenant AND d.actor=e.actor AND d.slot=e.slot AND d.version=e.version "
                         "WHERE e.tenant=? AND e.actor=? AND e.slot=? AND e.version>? ORDER BY e.version");
            q.bind(id).bind(after);
            std::size_t bytes = 0;
            bool full = false;
            std::string checked;
            std::int64_t checked_to = 0;
            while (q.row()) {
                const std::int64_t version = q.number(0), length = q.number(3);
                if (version != after + static_cast<std::int64_t>(page.events.size()) + 1) fail("JOURNAL_GAP");
                if (length < 0 || static_cast<std::uint64_t>(length) > MAX_BYTES) fail("CORRUPT_JOURNAL_PAYLOAD");
                if (page.events.size() == MAX_PAGE_EVENTS || static_cast<std::size_t>(length) > MAX_PAGE_BYTES - bytes) {
                    full = true;
                    break;
                }
                Event event{version, q.number(2), q.text(1), q.blob(4)};
                if (q.text(5) != event_digest(id, event)) fail("CORRUPT_JOURNAL_PAYLOAD");
                // Each event must belong to one complete stored command.
                if (version > checked_to || event.operation != checked) {
                    const auto proof = lookup(id, event.operation, nullptr);
                    if (!proof || version < proof->receipt.first_version || version > proof->receipt.last_version) fail("UNINDEXED_JOURNAL");
                    checked = event.operation;
                    checked_to = proof->receipt.last_version;
                }
                bytes += event.payload.size();
                page.events.push_back(std::move(event));
            }
            if (!full && after + static_cast<std::int64_t>(page.events.size()) != page.head) fail("JOURNAL_GAP");
            return page;
        });
    }

    /// The stored result of an operation, or nothing if it is new.
    std::optional<Receipt> find(const Stream& id, std::int64_t epoch, const std::string& operation, const Bytes& command) {
        identity(operation);
        return fenced(id, epoch, [&]() -> std::optional<Receipt> {
            auto proof = lookup(id, operation, &command);
            if (!proof) return std::nullopt;
            return std::move(proof->receipt);
        });
    }

    /// Stores one command's events and result, or nothing.
    Receipt append(const Stream& id, std::int64_t epoch, const std::string& operation, std::int64_t expected_version,
                   std::int64_t schema, const Bytes& command, const std::vector<Bytes>& events, const Bytes& result) {
        identity(operation);
        std::size_t bytes = command.size() + result.size();
        for (const auto& event : events) bytes += event.size();
        if (schema < 1 || schema > INT32_MAX || expected_version < 0 || events.empty() ||
            events.size() > static_cast<std::size_t>(MAX_EVENTS)) fail("INVALID_COMMAND");
        if (bytes > MAX_BYTES) fail("PAYLOAD_TOO_LARGE");
        return fenced(id, epoch, [&] {
            const std::string batch = events_digest(schema, events), outcome = hex(sha256(result));
            if (auto old = lookup(id, operation, &command)) {
                if (old->events_digest != batch || old->result_digest != outcome) fail("OP_ID_CONFLICT");
                return std::move(old->receipt);
            }
            const std::int64_t version = head(id), last = version + static_cast<std::int64_t>(events.size());
            if (version != expected_version) fail("VERSION_CONFLICT");
            std::int64_t next = version;
            for (const auto& payload : events) {
                const Event event{++next, schema, operation, payload};
                write(Query(db_, "INSERT INTO command_v2_events VALUES(?,?,?,?,?,?,?)")
                          .bind(id).bind(next).bind(operation).bind(schema).bind(payload));
                write(Query(db_, "INSERT INTO command_v2_event_digests VALUES(?,?,?,?,?)")
                          .bind(id).bind(next).bind(event_digest(id, event)));
            }
            write(Query(db_, "INSERT INTO command_v2_heads VALUES(?,?,?,?) ON CONFLICT(tenant,actor,slot) DO UPDATE SET version=excluded.version")
                      .bind(id).bind(last));
            write(Query(db_, "INSERT INTO command_v2_receipts VALUES(?,?,?,?,?,?,?,?,?)")
                      .bind(id).bind(operation).bind(hex(sha256(command))).bind(version + 1).bind(last)
                      .bind(static_cast<std::int64_t>(events.size())).bind(result));
            write(Query(db_, "INSERT INTO command_v2_receipt_proofs VALUES(?,?,?,?,?,?)").bind(id).bind(operation).bind(batch).bind(outcome));
            // Read back what was stored before saying that it is.
            const auto stored = lookup(id, operation, &command);
            if (this->epoch(id.actor) != epoch || head(id) != last || !stored || stored->receipt.first_version != version + 1 ||
                stored->receipt.last_version != last || stored->events_digest != batch || stored->receipt.result != result)
                fail("DURABLE_WRITE_MISMATCH");
            return Receipt{version + 1, last, result, false};
        });
    }

private:
    struct Proof {
        Receipt receipt;
        std::string events_digest, result_digest;
    };

    static void check(int code) {
        if (code != SQLITE_OK && code != SQLITE_ROW && code != SQLITE_DONE) fail("SQLITE_FAILURE");
    }

    class Query {
    public:
        Query(sqlite3* db, const char* sql) { check(sqlite3_prepare_v2(db, sql, -1, &q_, nullptr)); }
        ~Query() { sqlite3_finalize(q_); }
        Query(Query&& other) noexcept : q_(std::exchange(other.q_, nullptr)), bound_(other.bound_) {}
        Query(const Query&) = delete;
        Query& operator=(const Query&) = delete;
        Query& bind(const std::string& text) {
            check(sqlite3_bind_text(q_, ++bound_, text.data(), static_cast<int>(text.size()), SQLITE_TRANSIENT));
            return *this;
        }
        Query& bind(std::int64_t number) {
            check(sqlite3_bind_int64(q_, ++bound_, number));
            return *this;
        }
        Query& bind(const Bytes& bytes) {
            // An empty vector may have no address, and SQLite would store NULL.
            check(sqlite3_bind_blob(q_, ++bound_, bytes.empty() ? static_cast<const void*>("") : bytes.data(),
                                    static_cast<int>(bytes.size()), SQLITE_TRANSIENT));
            return *this;
        }
        Query& bind(const Stream& id) { return bind(id.tenant).bind(id.actor).bind(id.slot); }
        bool row() {
            const int code = sqlite3_step(q_);
            check(code);
            return code == SQLITE_ROW;
        }
        std::int64_t number(int column) {
            if (sqlite3_column_type(q_, column) != SQLITE_INTEGER) fail("CORRUPT_COMMAND_RECORD");
            return sqlite3_column_int64(q_, column);
        }
        /// Empty if the column is NULL, which no stored text is.
        std::string text(int column) {
            if (sqlite3_column_type(q_, column) == SQLITE_NULL) return "";
            const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(q_, column));
            return {text, static_cast<std::size_t>(sqlite3_column_bytes(q_, column))};
        }
        Bytes blob(int column) {
            if (sqlite3_column_type(q_, column) != SQLITE_BLOB) fail("CORRUPT_JOURNAL_PAYLOAD");
            const auto* bytes = static_cast<const std::uint8_t*>(sqlite3_column_blob(q_, column));
            return Bytes(bytes, bytes + sqlite3_column_bytes(q_, column));
        }

    private:
        sqlite3_stmt* q_ = nullptr;
        int bound_ = 0;
    };

    void run(const char* sql) { check(sqlite3_exec(db_, sql, nullptr, nullptr, nullptr)); }
    void write(Query& q) {
        if (q.row() || sqlite3_changes(db_) != 1) fail("DURABLE_WRITE_SUPPRESSED");
    }

    template <class Work> auto transaction(Work work) -> decltype(work()) {
        run("BEGIN IMMEDIATE");
        try {
            if constexpr (std::is_void_v<decltype(work())>) {
                work();
                run("COMMIT");
            } else {
                auto out = work();
                run("COMMIT");
                return out;
            }
        } catch (...) {
            sqlite3_exec(db_, "ROLLBACK", nullptr, nullptr, nullptr);
            throw;
        }
    }
    /// Checks the epoch before anything else, in the same transaction as the work.
    template <class Work> auto fenced(const Stream& id, std::int64_t epoch, Work work) -> decltype(work()) {
        if (id.tenant != tenant_) fail("WRONG_TENANT");
        identity(id.actor);
        identity(id.slot);
        if (epoch < 1) fail("INVALID_EPOCH");
        return transaction([&] {
            if (this->epoch(id.actor) != epoch) fail("STALE_EPOCH");
            return work();
        });
    }

    /// Other text is refused here, because this host cannot check that it is NFC.
    static void identity(const std::string& s) {
        bool blank = true;
        for (const char c : s) {
            if (c < 32 || c > 126) fail("INVALID_IDENTITY");
            blank &= c == ' ';
        }
        if (blank || s.size() > 128) fail("INVALID_IDENTITY");
    }

    std::int64_t epoch(const std::string& actor) {
        Query q(db_, "SELECT epoch FROM fences WHERE tenant=? AND actor=?");
        return q.bind(tenant_).bind(actor).row() ? q.number(0) : 0;
    }
    std::int64_t head(const Stream& id) {
        Query q(db_, "SELECT version FROM command_v2_heads WHERE tenant=? AND actor=? AND slot=?");
        return q.bind(id).row() ? q.number(0) : 0;
    }
    std::vector<std::string> event_types(const Stream& id) {
        std::vector<std::string> types;
        Query q(db_, "SELECT schema,type FROM command_v2_event_types WHERE tenant=? AND actor=? AND slot=? ORDER BY schema");
        q.bind(id);
        while (q.row()) {
            if (q.number(0) != static_cast<std::int64_t>(types.size()) + 1 || static_cast<std::int64_t>(types.size()) == MAX_EVENT_TYPES)
                fail("CORRUPT_EVENT_TYPES");
            types.push_back(q.text(1));
        }
        return types;
    }

    static std::string event_digest(const Stream& id, const Event& event) {
        Bytes out;
        for (const std::string& part : {std::string("atto-command-v2-event-v1"), id.tenant, id.actor, id.slot, event.operation})
            put_prefixed(out, part);
        put64(out, static_cast<std::uint64_t>(event.version));
        put32(out, static_cast<std::uint64_t>(event.schema));
        put_prefixed(out, event.payload);
        return hex(sha256(out));
    }
    static std::string events_digest(std::int64_t schema, const std::vector<Bytes>& events) {
        static constexpr char DIGITS[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        std::string text = "[" + std::to_string(schema) + ",[";
        for (const auto& event : events) {
            if (&event != &events.front()) text += ',';
            text += '"';
            for (std::size_t i = 0; i < event.size(); i += 3) {
                const std::size_t left = event.size() - i;
                const std::uint32_t n = static_cast<std::uint32_t>(event[i]) << 16 |
                    (left > 1 ? static_cast<std::uint32_t>(event[i + 1]) << 8 : 0u) | (left > 2 ? event[i + 2] : 0u);
                text += DIGITS[n >> 18];
                text += DIGITS[n >> 12 & 63];
                text += left > 1 ? DIGITS[n >> 6 & 63] : '=';
                text += left > 2 ? DIGITS[n & 63] : '=';
            }
            text += '"';
        }
        return hex(sha256(text + "]]"));
    }

    /// Finds a command and checks it, its events and its result against their digests.
    std::optional<Proof> lookup(const Stream& id, const std::string& operation, const Bytes* command) {
        Query q(db_, "SELECT r.command_hash,r.first_version,r.last_version,r.event_count,length(r.result_bytes),r.result_bytes,p.events_digest,p.result_digest "
                     "FROM command_v2_receipts r LEFT JOIN command_v2_receipt_proofs p "
                     "ON p.tenant=r.tenant AND p.actor=r.actor AND p.slot=r.slot AND p.op_id=r.op_id "
                     "WHERE r.tenant=? AND r.actor=? AND r.slot=? AND r.op_id=?");
        if (!q.bind(id).bind(operation).row()) return std::nullopt;
        if (command && q.text(0) != hex(sha256(*command))) fail("OP_ID_CONFLICT");
        const std::int64_t first = q.number(1), last = q.number(2), count = q.number(3), length = q.number(4);
        if (first < 1 || last < first || last > head(id) || count < 1 || count > MAX_EVENTS || last - first + 1 != count ||
            length < 0 || length > static_cast<std::int64_t>(MAX_BYTES)) fail("CORRUPT_COMMAND_RECORD");
        Proof proof{{first, last, q.blob(5), true}, q.text(6), q.text(7)};
        if (proof.events_digest.empty() || proof.result_digest.empty()) fail("UNVERIFIED_COMMAND_RECORD");
        if (hex(sha256(proof.receipt.result)) != proof.result_digest) fail("CORRUPT_COMMAND_RESULT");
        Query e(db_, "SELECT e.version,e.schema,e.op_id,length(e.payload),e.payload,d.digest FROM command_v2_events e "
                     "LEFT JOIN command_v2_event_digests d ON d.tenant=e.tenant AND d.actor=e.actor AND d.slot=e.slot AND d.version=e.version "
                     "WHERE e.tenant=? AND e.actor=? AND e.slot=? AND e.version BETWEEN ? AND ? ORDER BY e.version");
        e.bind(id).bind(first).bind(last);
        std::vector<Bytes> events;
        std::int64_t schema = 0;
        std::size_t total = 0;
        while (e.row()) {
            const std::int64_t size = e.number(3);
            if (size < 0 || static_cast<std::uint64_t>(size) > MAX_BYTES - total) fail("INCOMPLETE_COMMAND_JOURNAL");
            Event event{e.number(0), e.number(1), e.text(2), e.blob(4)};
            if (events.empty()) schema = event.schema;
            if (event.version != first + static_cast<std::int64_t>(events.size()) || event.schema != schema || schema < 1 ||
                schema > INT32_MAX || event.operation != operation) fail("INCOMPLETE_COMMAND_JOURNAL");
            if (e.text(5) != event_digest(id, event)) fail("CORRUPT_JOURNAL_PAYLOAD");
            total += event.payload.size();
            events.push_back(std::move(event.payload));
        }
        if (static_cast<std::int64_t>(events.size()) != count || events_digest(schema, events) != proof.events_digest)
            fail("INCOMPLETE_COMMAND_JOURNAL");
        return proof;
    }

    static constexpr const char* SCHEMA[] = {
        "CREATE TABLE IF NOT EXISTS fences(tenant TEXT NOT NULL,actor TEXT NOT NULL,epoch INTEGER NOT NULL,PRIMARY KEY(tenant,actor))",
        "CREATE TABLE IF NOT EXISTS command_v2_heads(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(tenant,actor,slot))",
        "CREATE TABLE IF NOT EXISTS command_v2_events(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,version INTEGER NOT NULL,op_id TEXT NOT NULL,schema INTEGER NOT NULL,payload BLOB NOT NULL,PRIMARY KEY(tenant,actor,slot,version))",
        "CREATE TABLE IF NOT EXISTS command_v2_receipts(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,op_id TEXT NOT NULL,command_hash TEXT NOT NULL,first_version INTEGER NOT NULL,last_version INTEGER NOT NULL,event_count INTEGER NOT NULL,result_bytes BLOB NOT NULL,PRIMARY KEY(tenant,actor,slot,op_id))",
        "CREATE TABLE IF NOT EXISTS command_v2_receipt_proofs(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,op_id TEXT NOT NULL,events_digest TEXT NOT NULL,result_digest TEXT NOT NULL,PRIMARY KEY(tenant,actor,slot,op_id))",
        "CREATE TRIGGER IF NOT EXISTS command_v2_receipt_proof_no_delete BEFORE DELETE ON command_v2_receipt_proofs BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_PROOF'); END",
        "CREATE TRIGGER IF NOT EXISTS command_v2_receipt_proof_no_update BEFORE UPDATE ON command_v2_receipt_proofs BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_PROOF'); END",
        "CREATE TABLE IF NOT EXISTS command_v2_event_digests(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,version INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,actor,slot,version))",
        "CREATE TRIGGER IF NOT EXISTS command_v2_event_digest_no_delete BEFORE DELETE ON command_v2_event_digests BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EVENT_DIGEST'); END",
        "CREATE TRIGGER IF NOT EXISTS command_v2_event_digest_no_update BEFORE UPDATE ON command_v2_event_digests BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EVENT_DIGEST'); END",
        "CREATE TABLE IF NOT EXISTS command_v2_event_types(tenant TEXT NOT NULL,actor TEXT NOT NULL,slot TEXT NOT NULL,schema INTEGER NOT NULL,type TEXT NOT NULL,PRIMARY KEY(tenant,actor,slot,schema))",
        "CREATE TRIGGER IF NOT EXISTS command_v2_event_type_no_delete BEFORE DELETE ON command_v2_event_types BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EVENT_TYPE'); END",
        "CREATE TRIGGER IF NOT EXISTS command_v2_event_type_no_update BEFORE UPDATE ON command_v2_event_types BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EVENT_TYPE'); END",
        "CREATE TRIGGER IF NOT EXISTS command_v2_immutable_delete BEFORE DELETE ON command_v2_receipts BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_RECEIPT'); END",
        "CREATE TRIGGER IF NOT EXISTS command_v2_immutable_update BEFORE UPDATE ON command_v2_receipts BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_RECEIPT'); END",
    };

    sqlite3* db_ = nullptr;
    std::string tenant_;
};
}  // namespace atto::event_sourced_v1
