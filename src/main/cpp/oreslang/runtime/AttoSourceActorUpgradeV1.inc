// The operator's side of actor hot upgrade, included by NativeSourceRootV1.cpp
// in a program linked with ATTO_ACTOR_UPGRADE=1. See AttoSourceActorUpgradeV1.h.
//
// All of it runs on the host thread, which otherwise only waits for the
// program to finish: an upgrade adds no thread and never blocks a carrier.
bool same_text(const char *left, uint64_t left_bytes, const char *right, uint64_t right_bytes) {
    return left_bytes == right_bytes && (!left_bytes || std::memcmp(left, right, left_bytes) == 0);
}
bool same_messages(const AttoSourceMailContractV1 &a, const AttoSourceMailContractV1 &b) {
    return same_text(a.messages, a.message_bytes, b.messages, b.message_bytes);
}
// The state is kept as it is, and init runs again after a restart with the
// arguments of the first start, so both must be exactly the same.
bool same_actor(const AttoSourceMailContractV1 &a, const AttoSourceMailContractV1 &b) {
    return same_messages(a, b) && same_text(a.init, a.init_bytes, b.init, b.init_bytes) &&
           same_text(a.state, a.state_bytes, b.state, b.state_bytes);
}
bool valid_contract(const AttoSourceMailContractV1 &contract) {
    if (contract.abi_version != ATTO_SOURCE_MAIL_CONTRACT_V1 || contract.struct_size != sizeof contract)
        return false;
    for (const auto &[text, bytes] : {std::pair{contract.messages, contract.message_bytes},
                                      std::pair{contract.init, contract.init_bytes}, std::pair{contract.state, contract.state_bytes}})
        // '?' stands for a type that the compiler cannot compare.
        if (!text || bytes > 1024 * 1024 || !valid_text({text, bytes}) || std::memchr(text, '?', bytes))
            return false;
    return contract.message_bytes != 0;
}
size_t mail_position(const MailImage &image, size_t type) {
    return static_cast<size_t>(std::find(image.types.begin(), image.types.end(), type) - image.types.begin());
}
std::shared_ptr<MailImage> mail_image(OresSourceRootContextV1 &context, uint64_t id) {
    for (const auto &image : context.mail_images)
        if (image->id == id)
            return image;
    return nullptr;
}
int upgrade_load(OresSourceRootContextV1 &context, const std::string &path, const std::string &sha256, uint64_t &id) {
    constexpr size_t most_images = 64, most_types = 65536;
    uint8_t digest[32];
    if (sha256.size() != 64)
        return ATTO_UPGRADE_INVALID_ARGUMENT;
    for (size_t i = 0; i < 32; ++i) {
        const auto [end, code] = std::from_chars(&sha256[2 * i], &sha256[2 * i] + 2, digest[i], 16);
        if (code != std::errc{} || end != &sha256[2 * i] + 2)
            return ATTO_UPGRADE_INVALID_ARGUMENT;
    }
    if (context.mail_images.size() >= most_images || context.mail_types.size() >= most_types)
        return ATTO_UPGRADE_RESOURCE_LIMIT;
    auto image = std::make_shared<MailImage>();
    image->library = atto_image_open_verified_v1(path.c_str(), digest);
    if (!image->library)
        return ATTO_UPGRADE_INVALID_ARTIFACT;
    const auto refuse = [&](int status) {
        (void)dlclose(image->library);
        return status;
    };
    const auto *count = static_cast<const uint64_t *>(dlsym(image->library, "oreslang_source_mail_actor_count_v1"));
    const auto *table = static_cast<const OresSourceMailActorDescriptorV1 *>(
        dlsym(image->library, "oreslang_source_mail_actor_table_v1"));
    image->contracts = static_cast<const AttoSourceMailContractV1 *>(
        dlsym(image->library, "atto_source_mail_contract_table_v1"));
    if (!count || !image->contracts || !mail_admit_table(context, *image, table, *count))
        return refuse(ATTO_UPGRADE_INVALID_ARTIFACT);
    for (size_t i = 0; i < image->types.size(); ++i)
        if (!valid_contract(image->contracts[i]))
            return refuse(ATTO_UPGRADE_INVALID_ARTIFACT);
    // An actor name has one mail type in the whole process, because a
    // reference made by one image can reach code of any other.
    for (const auto &loaded : context.mail_images) {
        for (size_t i = 0; i < image->types.size(); ++i) {
            const auto other = mail_position(*loaded, image->types[i]);
            if (other < loaded->types.size() && !same_messages(image->contracts[i], loaded->contracts[other]))
                return refuse(ATTO_UPGRADE_INCOMPATIBLE);
        }
        // Equal names in two modules cannot be told apart from outside.
        for (const auto *each : {loaded.get(), image.get()})
            for (const auto &[name, type] : context.mail_types)
                if (each->find(type) && name.find('\n') != std::string::npos)
                    return refuse(ATTO_UPGRADE_INCOMPATIBLE);
    }
    image->sha256 = sha256;
    image->id = id = ++context.mail_image_ids;
    context.mail_images.push_back(std::move(image));
    return ATTO_UPGRADE_OK;
}
int upgrade_publish(OresSourceRootContextV1 &context, int64_t id, uint64_t image_id, uint64_t &generation, bool rollback) {
    std::lock_guard<std::mutex> guard(context.mailbox_mutex);
    const auto found = context.actors.find(id);
    if (found == context.actors.end() || !found->second.mail)
        return ATTO_UPGRADE_BAD_MEMBER;
    auto &mail = *found->second.mail;
    if (mail.ended || mail.stopping || mail.dropped)
        return ATTO_UPGRADE_BAD_MEMBER;
    if (mail.generation != generation || generation == UINT64_MAX)
        return ATTO_UPGRADE_STALE_GENERATION;
    const auto image = mail_image(context, rollback ? mail.previous : image_id);
    if (!image)
        return rollback ? ATTO_UPGRADE_ROLLBACK_UNAVAILABLE : ATTO_UPGRADE_INVALID_ARGUMENT;
    const auto &current = *mail.route.image.get();
    if (image.get() == &current)
        return ATTO_UPGRADE_INVALID_ARGUMENT;
    const auto from = mail_position(current, mail.type), to = mail_position(*image, mail.type);
    if (to == image->types.size() || !same_actor(current.contracts[from], image->contracts[to]) ||
        current.descriptors[from]->serial != image->descriptors[to]->serial ||
        !valid_contract(current.contracts[from]))
        return ATTO_UPGRADE_INCOMPATIBLE;
    // A second rollback would return to the code that was just rejected.
    mail.previous = rollback ? 0 : current.id;
    mail.route = {MailLease(*image), image->descriptors[to]};
    generation = ++mail.generation;
    mail_kick_locked(context, found->second);
    return ATTO_UPGRADE_OK;
}
int upgrade_unload(OresSourceRootContextV1 &context, uint64_t id) {
    const auto found = std::find_if(context.mail_images.begin(), context.mail_images.end(),
                                    [id](const auto &image) { return image->id == id; });
    if (found == context.mail_images.end() || !(*found)->library)
        return ATTO_UPGRADE_INVALID_ARGUMENT;
    // Leases are copied only from an actor or by this thread, so none can
    // appear once the count is zero.
    if ((*found)->leases.load(std::memory_order_acquire))
        return ATTO_UPGRADE_BUSY;
    void *library = (*found)->library;
    context.mail_images.erase(found);
    return dlclose(library) ? ATTO_UPGRADE_INVALID_ARTIFACT : ATTO_UPGRADE_OK;
}
class ActorControl {
    static constexpr size_t most_request = 8192, most_backlog = 4 * 1024 * 1024;
    int fd_ = -1;
    std::string input_, output_;

    static const char *status_name(int status) {
        switch (status) {
        case ATTO_UPGRADE_INVALID_ARTIFACT: return "INVALID_ARTIFACT";
        case ATTO_UPGRADE_INCOMPATIBLE: return "INCOMPATIBLE";
        case ATTO_UPGRADE_STALE_GENERATION: return "STALE_GENERATION";
        case ATTO_UPGRADE_BUSY: return "BUSY";
        case ATTO_UPGRADE_BAD_MEMBER: return "BAD_MEMBER";
        case ATTO_UPGRADE_RESOURCE_LIMIT: return "RESOURCE_LIMIT";
        case ATTO_UPGRADE_ROLLBACK_UNAVAILABLE: return "ROLLBACK_UNAVAILABLE";
        default: return "INVALID_ARGUMENT";
        }
    }
    void answer(int status, const std::string &detail = "") {
        output_ += status == ATTO_UPGRADE_OK ? "ok" + detail
                                             : "error " + std::to_string(status) + " " + status_name(status);
        output_ += '\n';
    }
    void list_actors(OresSourceRootContextV1 &context) {
        std::lock_guard<std::mutex> guard(context.mailbox_mutex);
        for (const auto &[id, actor] : context.actors) {
            if (!actor.mail || actor.mail->ended || actor.mail->dropped)
                continue;
            const auto &mail = *actor.mail;
            output_ += "actor " + std::to_string(id) + " " + mail.name + " image=" + std::to_string(mail.route.image.get()->id) +
                       " generation=" + std::to_string(mail.generation) + " adopted=" + std::to_string(mail.adopted) +
                       " previous=" + std::to_string(mail.previous) + " queued=" + std::to_string(mail.inbox.size()) +
                       (mail.stopping ? " stopping\n" : "\n");
        }
        answer(ATTO_UPGRADE_OK);
    }
    void list_images(OresSourceRootContextV1 &context) {
        for (const auto &image : context.mail_images)
            output_ += "image " + std::to_string(image->id) + " " + (image->library ? image->sha256 : "program") +
                       " leases=" + std::to_string(image->leases.load(std::memory_order_acquire)) + "\n";
        answer(ATTO_UPGRADE_OK);
    }
    // Splits off the next word; the last argument may hold spaces.
    static std::string_view word(std::string_view &rest) {
        const auto end = std::min(rest.find(' '), rest.size());
        const auto result = rest.substr(0, end);
        rest.remove_prefix(std::min(end + 1, rest.size()));
        return result;
    }
    template <class T> static bool number(std::string_view &rest, T &out) {
        const auto text = word(rest);
        const auto [end, code] = std::from_chars(text.data(), text.data() + text.size(), out);
        return code == std::errc{} && end == text.data() + text.size();
    }
    void request(OresSourceRootContextV1 &context, std::string_view rest) {
        const auto name = word(rest);
        int64_t actor = 0;
        uint64_t image = 0, generation = 0;
        if (name == "actors" && rest.empty())
            list_actors(context);
        else if (name == "images" && rest.empty())
            list_images(context);
        else if (name == "load") {
            const std::string sha256(word(rest)), path(rest);
            const bool usable = !path.empty() && path[0] == '/' && path.find('\0') == std::string::npos;
            const auto status = usable ? upgrade_load(context, path, sha256, image) : ATTO_UPGRADE_INVALID_ARGUMENT;
            answer(status, " image=" + std::to_string(image));
        } else if (name == "publish" && number(rest, actor) && number(rest, image) && number(rest, generation) && rest.empty()) {
            const auto status = upgrade_publish(context, actor, image, generation, false);
            answer(status, " generation=" + std::to_string(generation));
        } else if (name == "rollback" && number(rest, actor) && number(rest, generation) && rest.empty()) {
            const auto status = upgrade_publish(context, actor, 0, generation, true);
            answer(status, " generation=" + std::to_string(generation));
        } else if (name == "unload" && number(rest, image) && rest.empty())
            answer(upgrade_unload(context, image));
        else
            answer(ATTO_UPGRADE_INVALID_ARGUMENT);
    }
    void disconnect() {
        (void)::close(fd_);
        fd_ = -1;
    }
    // False when the operator has not read everything yet, or is gone.
    bool flush() {
        while (!output_.empty()) {
            const auto count = ::send(fd_, output_.data(), output_.size(), MSG_DONTWAIT);
            if (count > 0)
                output_.erase(0, static_cast<size_t>(count));
            else if (count < 0 && errno == EINTR)
                continue;
            else {
                if (count == 0 || (errno != EAGAIN && errno != EWOULDBLOCK) || output_.size() > most_backlog)
                    disconnect();
                return false;
            }
        }
        return true;
    }

  public:
    explicit ActorControl(int fd) : fd_(fd) {
        if (fd < 0)
            return;
        // Only a local socket that the parent process handed over will do.
        sockaddr_storage address{};
        socklen_t bytes = sizeof address, size = sizeof(int);
        int type = 0;
        if (getsockname(fd, reinterpret_cast<sockaddr *>(&address), &bytes) || address.ss_family != AF_UNIX ||
            getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &size) || type != SOCK_STREAM ||
            fcntl(fd, F_SETFD, FD_CLOEXEC) == -1)
            throw std::runtime_error("--actor-control-fd needs a connected local stream socket");
    }
    ActorControl(const ActorControl &) = delete;
    ActorControl &operator=(const ActorControl &) = delete;
    ~ActorControl() {
        if (fd_ >= 0)
            disconnect();
    }
    // One request is answered in full before the next is read.
    void poll(OresSourceRootContextV1 &context) {
        while (fd_ >= 0 && flush()) {
            if (const auto end = input_.find('\n'); end != std::string::npos) {
                const auto line = input_.substr(0, end);
                input_.erase(0, end + 1);
                request(context, line);
                continue;
            }
            char block[4096];
            const auto count = ::recv(fd_, block, sizeof block, MSG_DONTWAIT);
            if (count < 0 && errno == EINTR)
                continue;
            if (count < 0 && (errno == EAGAIN || errno == EWOULDBLOCK))
                return;
            if (count <= 0 || input_.size() + static_cast<size_t>(count) > most_request) {
                disconnect();
                return;
            }
            input_.append(block, static_cast<size_t>(count));
        }
    }
};
