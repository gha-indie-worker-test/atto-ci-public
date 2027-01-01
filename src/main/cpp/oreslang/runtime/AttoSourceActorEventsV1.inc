// What general actors did, for atto-debugger (docs/ACTOR_EVENTS_V1.md).
// Included by NativeSourceRootV1.cpp. Only a runtime that is built with
// ATTO_SOURCE_ACTOR_EVENTS has any of this.
//
// Every actor has one buffer of fixed size, which only its own lane writes.
// Code that runs on no general actor, such as main, shares the root's buffer
// and holds mailbox_mutex. Recording does not allocate, lock, wait or fail; a
// full buffer forgets its oldest event, and the file says how many it forgot.
enum class MailEventKind : uint8_t { spawn, send, receive, panic_notice, restart, stop, cancel, mailbox_pressure };
#if defined(ATTO_SOURCE_ACTOR_EVENTS) && ATTO_SOURCE_ACTOR_EVENTS
constexpr size_t mail_event_buffer = 256;
struct MailEvent {
    uint64_t sequence = 0, incarnation = 0, image = 0, value = 0;
    int64_t peer = 0;
    MailEventKind kind = MailEventKind::spawn;
};
class MailEvents {
    std::array<MailEvent, mail_event_buffer> ring_{};
    uint64_t recorded_ = 0;

  public:
    uint64_t incarnation = 1;
    void add(std::atomic<uint64_t> &sequence, uint64_t image, MailEventKind kind, int64_t peer, uint64_t value) noexcept {
        ring_[recorded_++ % ring_.size()] = {sequence.fetch_add(1, std::memory_order_relaxed), incarnation, image, value, peer, kind};
    }
    uint64_t dropped() const { return recorded_ > ring_.size() ? recorded_ - ring_.size() : 0; }
    size_t kept() const { return static_cast<size_t>(recorded_ - dropped()); }
    const MailEvent &at(size_t index) const { return ring_[(dropped() + index) % ring_.size()]; }
};
// All buffers as text. Call it when no lane runs any more.
class MailEventFile {
    std::string actors_;
    std::vector<std::pair<MailEvent, int64_t>> events_;

  public:
    void add(int64_t id, std::string_view name, const MailEvents &events) {
        std::string shown(name);
        for (char &c : shown)
            if (static_cast<unsigned char>(c) < ' ' || c == 127)
                c = '?';
        actors_ += "actor\t" + std::to_string(id) + '\t' + shown + '\t' + std::to_string(events.kept()) + '\t' +
            std::to_string(events.dropped()) + '\n';
        for (size_t i = 0; i < events.kept(); ++i)
            events_.emplace_back(events.at(i), id);
    }
    bool write(int fd) {
        static constexpr const char *names[] = {"spawn", "send", "receive", "panic_notice", "restart", "stop", "cancel", "mailbox_pressure"};
        std::sort(events_.begin(), events_.end(), [](const auto &a, const auto &b) { return a.first.sequence < b.first.sequence; });
        std::string text = "atto-actor-events-v1\n" + actors_;
        for (const auto &[event, actor] : events_) {
            text += "event";
            for (const auto value : {event.sequence, static_cast<uint64_t>(actor), event.incarnation, event.image})
                text += '\t' + std::to_string(value);
            text += std::string("\t") + names[static_cast<size_t>(event.kind)];
            const bool mail = event.kind == MailEventKind::send || event.kind == MailEventKind::receive;
            text += '\t' + (event.peer ? std::to_string(event.peer) : "-") + '\t' + (mail ? std::to_string(event.value) : "-") + '\n';
        }
        // A file without this line is not complete.
        text += "end\t" + std::to_string(events_.size()) + '\n';
        for (size_t done = 0; done < text.size();) {
            const auto count = ::write(fd, text.data() + done, text.size() - done);
            if (count < 0 && errno == EINTR)
                continue;
            if (count <= 0)
                return false;
            done += static_cast<size_t>(count);
        }
        return true;
    }
};
#endif
