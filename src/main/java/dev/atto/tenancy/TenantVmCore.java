package dev.atto.tenancy;

import static java.lang.foreign.ValueLayout.ADDRESS;
import static java.lang.foreign.ValueLayout.JAVA_BYTE;
import static java.lang.foreign.ValueLayout.JAVA_INT;

import java.lang.foreign.Arena;
import java.lang.foreign.FunctionDescriptor;
import java.lang.foreign.Linker;
import java.lang.foreign.MemorySegment;
import java.lang.foreign.SymbolLookup;
import java.lang.invoke.MethodHandle;
import java.nio.file.Path;

/** {@code TenantVmCApi.h}, version 1. */
final class TenantVmCore {
    private static final int REQUIRED_API_VERSION = 1;
    private static TenantVmCore current;

    private final Path path;
    private final SymbolLookup library;
    private final MethodHandle version, hostNew, guestLoad, openGuest, spawn, call, stopActor, beginShutdown, kill, waitClosed;
    private final MethodHandle hostFree, guestFree, vmFree, actorFree;

    /** One process has one core, because the core owns the process's fault handlers. */
    static synchronized TenantVmCore use(Path path) {
        if (!path.isAbsolute()) throw new IllegalArgumentException("the core's path must be absolute");
        Path normal = path.normalize();
        if (current == null) current = new TenantVmCore(normal);
        if (!current.path.equals(normal)) throw new IllegalStateException("this process already uses the core at " + current.path);
        return current;
    }

    private TenantVmCore(Path path) {
        this.path = path;
        library = SymbolLookup.libraryLookup(path, Arena.global());
        version = bind("api_version", FunctionDescriptor.of(JAVA_INT));
        int found;
        try {
            found = (int) version.invokeExact();
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        }
        if (found < REQUIRED_API_VERSION)
            throw new UnsupportedOperationException("libtenantvm has API version " + found + ", and " + REQUIRED_API_VERSION + " is needed");
        hostNew = bind("host_new", FunctionDescriptor.of(ADDRESS, JAVA_INT, JAVA_INT));
        guestLoad = bind("guest_load", FunctionDescriptor.of(ADDRESS, ADDRESS, ADDRESS));
        openGuest = bind("open_guest", FunctionDescriptor.of(ADDRESS, ADDRESS, ADDRESS, ADDRESS, JAVA_INT, ADDRESS));
        spawn = bind("spawn", FunctionDescriptor.of(ADDRESS, ADDRESS, ADDRESS, JAVA_INT, ADDRESS));
        call = bind("call", FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS, ADDRESS, JAVA_INT, ADDRESS, JAVA_INT, ADDRESS));
        stopActor = bind("stop_actor", FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS));
        beginShutdown = bind("begin_shutdown", FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS));
        kill = bind("kill", FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS));
        waitClosed = bind("wait_closed", FunctionDescriptor.of(JAVA_INT, ADDRESS, ADDRESS));
        hostFree = bind("host_free", FunctionDescriptor.ofVoid(ADDRESS));
        guestFree = bind("guest_free", FunctionDescriptor.ofVoid(ADDRESS));
        vmFree = bind("vm_free", FunctionDescriptor.ofVoid(ADDRESS));
        actorFree = bind("actor_free", FunctionDescriptor.ofVoid(ADDRESS));
    }

    private MethodHandle bind(String name, FunctionDescriptor type) {
        MemorySegment symbol = library.find("ores_vm_c_" + name)
                .orElseThrow(() -> new UnsatisfiedLinkError(path + " has no ores_vm_c_" + name));
        return Linker.nativeLinker().downcallHandle(symbol, type);
    }

    private static AssertionError unexpected(Throwable thrown) {
        if (thrown instanceof Error error) throw error;
        if (thrown instanceof RuntimeException exception) throw exception;
        return new AssertionError("a call into the tenant-VM core threw", thrown); // C cannot throw
    }

    /**
     * A native object. The C API forbids freeing one while a call uses it, and wants tenants and actors freed before
     * their host. So every call and every child holds a reference, and the last one to let go frees the object.
     */
    static final class Handle {
        private final MemorySegment raw;
        private final Handle parent;
        private final MethodHandle free;
        private int references = 1;

        /** Takes over the caller's reference to {@code parent}. */
        private Handle(MemorySegment raw, Handle parent, MethodHandle free) {
            this.raw = raw;
            this.parent = parent;
            this.free = free;
        }

        synchronized Handle acquire() {
            if (references == 0) throw new IllegalStateException("already closed");
            ++references;
            return this;
        }

        void release() {
            synchronized (this) {
                if (--references != 0) return;
            }
            try {
                free.invokeExact(raw);
            } catch (Throwable thrown) {
                throw unexpected(thrown);
            }
            if (parent != null) parent.release();
        }

        private MemorySegment host() {
            return parent == null ? raw : parent.host();
        }
    }

    private static Handle own(MemorySegment raw, Handle parent, MethodHandle free) {
        if (raw.address() != 0) return new Handle(raw, parent, free);
        if (parent != null) parent.release();
        return null;
    }

    /** Each of the functions below that makes an object returns null if the core refused. */
    Handle hostNew(int carriers, int maxTenants) {
        try {
            return own((MemorySegment) hostNew.invokeExact(carriers, maxTenants), null, hostFree);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        }
    }

    Handle guestLoad(String file, String sha256) {
        try (Arena arena = Arena.ofConfined()) {
            return own((MemorySegment) guestLoad.invokeExact(arena.allocateFrom(file), arena.allocateFrom(sha256)), null, guestFree);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        }
    }

    Handle openGuest(Handle host, String tenant, Handle guest, int deadlineMs, TenantVmStatus[] status) {
        guest.acquire();
        try (Arena arena = Arena.ofConfined()) {
            MemorySegment code = arena.allocate(JAVA_INT), name = arena.allocateFrom(tenant);
            host.acquire(); // for the new tenant
            MemorySegment vm = (MemorySegment) openGuest.invokeExact(host.raw, name, guest.raw, deadlineMs, code);
            status[0] = TenantVmStatus.of(code.get(JAVA_INT, 0));
            return own(vm, host, vmFree);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        } finally {
            guest.release();
        }
    }

    Handle spawn(Handle vm, int kind, TenantVmStatus[] status) {
        try (Arena arena = Arena.ofConfined()) {
            MemorySegment code = arena.allocate(JAVA_INT);
            vm.acquire(); // for the new actor
            MemorySegment actor = (MemorySegment) spawn.invokeExact(vm.host(), vm.raw, kind, code);
            status[0] = TenantVmStatus.of(code.get(JAVA_INT, 0));
            return own(actor, vm, actorFree);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        }
    }

    TenantActor.Turn call(Handle actor, byte[] input, int replyCapacity) {
        actor.acquire();
        try (Arena arena = Arena.ofConfined()) {
            MemorySegment from = arena.allocate(Math.max(1, input.length));
            MemorySegment.copy(input, 0, from, JAVA_BYTE, 0, input.length);
            MemorySegment to = arena.allocate(Math.max(1, replyCapacity));
            MemorySegment length = arena.allocate(JAVA_INT);
            TenantVmStatus status = TenantVmStatus.of((int) call.invokeExact(actor.host(), actor.raw, from, input.length, to, replyCapacity, length));
            int replyLength = length.get(JAVA_INT, 0);
            byte[] reply = new byte[status == TenantVmStatus.OK ? replyLength : 0];
            MemorySegment.copy(to, JAVA_BYTE, 0, reply, 0, reply.length);
            return new TenantActor.Turn(status, reply, replyLength);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        } finally {
            actor.release();
        }
    }

    TenantVmStatus stopActor(Handle actor) { return TenantVmStatus.of(request(stopActor, actor)); }
    TenantVmStatus beginShutdown(Handle vm) { return TenantVmStatus.of(request(beginShutdown, vm)); }
    TenantVmStatus kill(Handle vm) { return TenantVmStatus.of(request(kill, vm)); }
    TenantVmEnd waitClosed(Handle vm) { return TenantVmEnd.of(request(waitClosed, vm)); }

    private static int request(MethodHandle function, Handle target) {
        target.acquire();
        try {
            return (int) function.invokeExact(target.host(), target.raw);
        } catch (Throwable thrown) {
            throw unexpected(thrown);
        } finally {
            target.release();
        }
    }
}
