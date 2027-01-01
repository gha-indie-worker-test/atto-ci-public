//! Runs tenant VMs inside this process, on the core that every Atto backend shares (`libtenantvm`, from
//! `atto-source.llvm`). Guests run on the core's own threads and only see their own memory.
//!
//! Every type here may be used from any thread. A tenant keeps its host running, and an actor keeps its tenant's
//! handle, so they can be dropped in any order.
mod ffi;
mod turn;

use ffi::Raw;
use std::ffi::CString;
use std::fmt;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use turn::Queue;
pub use turn::TenantTurn;

const REQUIRED_API_VERSION: u32 = 3;

macro_rules! codes {
    ($(#[$doc:meta])* $name:ident { $($variant:ident = $code:literal),+ $(,)? }) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum $name {
            $($variant,)+
            /// A code that is newer than this crate.
            Unknown(i32),
        }
        impl $name {
            fn from_code(code: i32) -> Self {
                match code { $($code => Self::$variant,)+ other => Self::Unknown(other) }
            }
        }
        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::Debug::fmt(self, f)
            }
        }
    };
}
codes! {
    /// How a request to the core ended. The numbers are frozen in `TenantVmCApi.h`.
    Status {
        Ok = 0, InvalidArgument = 1, DuplicateTenant = 2, TenantQuota = 3, HeapQuota = 4, OutOfAddressSpace = 5,
        StaleHandle = 6, ForeignHandle = 7, NotRunning = 8, Busy = 9, PayloadTooLarge = 10, ActorQuota = 11,
        UnknownActor = 12, ActorStopping = 13, MailboxFull = 14, HeapBudget = 15, BadKind = 16, GuestError = 17,
        ReplyTooLarge = 18, TenantFailed = 19, HostClosed = 20, SignalHandlerLost = 21, ActorRestarted = 22,
        ActorTerminated = 23, ConfidentialComputeUnavailable = 24,
    }
}
codes! {
    /// Why a tenant ended. Frozen like [`Status`].
    End {
        None = 0, MemoryFault = 1, WildAccess = 2, StackOverflow = 3, Trap = 4, TurnDeadline = 5, CpuBudget = 6,
        HostKill = 7, HostClosed = 8,
    }
}

/// Who vouches for a guest. The default is the one that is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum GuestTrust {
    /// Code from a tenant that nobody here reviewed. Refused until the Spectre tests and an outside security review
    /// have passed.
    #[default]
    Untrusted,
    /// The operator reviewed this exact library. The core still confines it.
    Reviewed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The library is older than this crate needs.
    CoreTooOld(u32),
    /// Too few carriers or tenants, or the core could not start its threads.
    HostNotStarted,
    UntrustedGuest,
    /// The file is not a guest library with that SHA-256.
    NotThatGuest,
    /// The core refused.
    Refused(Status),
}
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::CoreTooOld(version) => write!(
                f,
                "libtenantvm has API version {version}, and version {REQUIRED_API_VERSION} is needed"
            ),
            Self::HostNotStarted => f.write_str("the tenant-VM core could not start"),
            Self::UntrustedGuest => f.write_str(
                "untrusted guests are refused until the tenant-VM core has passed its security review",
            ),
            Self::NotThatGuest => f.write_str("not a guest library with that SHA-256"),
            Self::Refused(status) => write!(f, "the tenant-VM core refused: {status}"),
        }
    }
}
impl std::error::Error for Error {}

/// A turn that gave no reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CallError {
    pub status: Status,
    /// For [`Status::ReplyTooLarge`], the size the reply buffer needs. The turn has already run.
    pub needed: usize,
}
impl fmt::Display for CallError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "the turn failed: {}", self.status)
    }
}
impl std::error::Error for CallError {}

/// What one tenant may use. A tenant at a limit gets the status that is named with it. Zero is refused, except where
/// it has a meaning below.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(C)] // OresVmCLimits
pub struct TenantLimits {
    /// Memory of all its actors: [`Status::HeapBudget`].
    pub heap_bytes: u64,
    /// Memory of this process that its waiting messages may hold: [`Status::Busy`].
    pub max_queued_bytes: u64,
    /// Turn time over its whole life, 0 for no limit. Then it ends, with [`End::CpuBudget`].
    pub cpu_budget_ms: u64,
    /// Alive at once: [`Status::ActorQuota`].
    pub max_actors: u32,
    /// Messages that wait for one actor: [`Status::MailboxFull`].
    pub mailbox_capacity: u32,
    /// Messages that wait in the whole tenant: [`Status::Busy`].
    pub max_inflight: u32,
    /// Threads that it can hold at once. More turns wait.
    pub max_parallel_turns: u32,
    /// One message: [`Status::PayloadTooLarge`].
    pub max_payload_bytes: u32,
    /// One reply: [`Status::ReplyTooLarge`].
    pub max_reply_bytes: u32,
    /// CPU time of one turn.
    pub turn_deadline_ms: u32,
    /// Restarts of one actor within the window, 0 for none. Then it ends: [`Status::ActorTerminated`].
    pub restart_budget: u32,
    pub restart_window_ms: u32,
    /// The wait before its next turn, which doubles with each failure in the window. 0 for none.
    pub restart_backoff_ms: u32,
}
impl Default for TenantLimits {
    /// The core's own defaults.
    fn default() -> Self {
        let mut limits = Self {
            heap_bytes: 0,
            max_queued_bytes: 0,
            cpu_budget_ms: 0,
            max_actors: 0,
            mailbox_capacity: 0,
            max_inflight: 0,
            max_parallel_turns: 0,
            max_payload_bytes: 0,
            max_reply_bytes: 0,
            turn_deadline_ms: 0,
            restart_budget: 0,
            restart_window_ms: 0,
            restart_backoff_ms: 0,
        };
        unsafe { ffi::ores_vm_c_default_limits(&mut limits) };
        limits
    }
}

/// What one tenant has used. The first six only grow. After the tenant has ended they are final, and the others are 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(C)] // OresVmCUsage
pub struct TenantUsage {
    pub turns: u64,
    /// How long its turns held a thread. This is elapsed time, so it includes waiting for a busy CPU.
    pub turn_ns: u64,
    pub actor_restarts: u64,
    /// Actors that spent their restart budget.
    pub actors_terminated: u64,
    /// Messages that a restart lost where no caller could be told.
    pub mail_lost: u64,
    /// Messages that waited for an actor that was terminated.
    pub mail_abandoned: u64,
    /// Memory taken from the system at this moment.
    pub committed_bytes: u64,
    /// The part of it that was given to actors.
    pub used_bytes: u64,
    pub live_actors: u64,
    pub waiting_messages: u64,
}
const _: () = assert!(size_of::<TenantLimits>() == 64 && size_of::<TenantUsage>() == 80);

// Each owner below holds a live pointer from the matching C function until its `drop`, and the `Arc`s keep a parent
// alive for as long as its children. That is what the C API asks for, and it allows every handle on any thread.
struct HostOwner {
    raw: Raw,
    /// Made when the first asynchronous turn starts.
    queue: OnceLock<Option<Queue>>,
}
struct GuestOwner(Raw);
struct VmOwner {
    raw: Raw,
    host: Arc<HostOwner>,
}
struct ActorOwner {
    raw: Raw,
    vm: Arc<VmOwner>,
}
unsafe impl Send for HostOwner {}
unsafe impl Sync for HostOwner {}
unsafe impl Send for GuestOwner {}
unsafe impl Sync for GuestOwner {}
unsafe impl Send for VmOwner {}
unsafe impl Sync for VmOwner {}
unsafe impl Send for ActorOwner {}
unsafe impl Sync for ActorOwner {}

impl Drop for HostOwner {
    fn drop(&mut self) {
        unsafe { ffi::ores_vm_c_host_free(self.raw) } // ends every turn, and only then may the queue close
    }
}
impl Drop for GuestOwner {
    fn drop(&mut self) {
        unsafe { ffi::ores_vm_c_guest_free(self.0) }
    }
}
impl Drop for VmOwner {
    fn drop(&mut self) {
        unsafe { ffi::ores_vm_c_vm_free(self.raw) }
    }
}
impl Drop for ActorOwner {
    fn drop(&mut self) {
        unsafe { ffi::ores_vm_c_actor_free(self.raw) }
    }
}

/// The tenants of this process. Dropping it takes no more tenants. Open ones go on, and the core stops after the last.
pub struct TenantVmHost(Arc<HostOwner>);

impl TenantVmHost {
    /// `carriers` threads run guests, and `max_tenants` can be open at once.
    pub fn new(carriers: u32, max_tenants: u32) -> Result<Self, Error> {
        let version = unsafe { ffi::ores_vm_c_api_version() };
        if version < REQUIRED_API_VERSION {
            return Err(Error::CoreTooOld(version));
        }
        let host = unsafe { ffi::ores_vm_c_host_new(carriers, max_tenants) };
        if host.is_null() {
            return Err(Error::HostNotStarted);
        }
        Ok(Self(Arc::new(HostOwner {
            raw: host,
            queue: OnceLock::new(),
        })))
    }

    /// Admits a lowered guest library by its SHA-256. Loading a library already runs its code, so an untrusted one is
    /// refused before the file is opened.
    pub fn load_guest(
        &self,
        path: &str,
        sha256: &str,
        trust: GuestTrust,
    ) -> Result<TenantGuest, Error> {
        if trust != GuestTrust::Reviewed {
            return Err(Error::UntrustedGuest);
        }
        let (Ok(path), Ok(sha256)) = (CString::new(path), CString::new(sha256)) else {
            return Err(Error::NotThatGuest);
        };
        let guest = unsafe { ffi::ores_vm_c_guest_load(path.as_ptr(), sha256.as_ptr()) };
        if guest.is_null() {
            return Err(Error::NotThatGuest);
        }
        Ok(TenantGuest(GuestOwner(guest)))
    }

    /// [`Self::open_limited`] with the default limits and this deadline for one turn.
    pub fn open(
        &self,
        tenant: &str,
        guest: &TenantGuest,
        turn_deadline: Duration,
    ) -> Result<TenantVm, Error> {
        // The core refuses a deadline of zero.
        let turn_deadline_ms = u32::try_from(turn_deadline.as_millis())
            .map_err(|_| Error::Refused(Status::InvalidArgument))?;
        let limits = TenantLimits {
            turn_deadline_ms,
            ..TenantLimits::default()
        };
        self.open_limited(tenant, guest, &limits)
    }

    /// `tenant` is up to 128 ASCII letters, digits, `.`, `_` and `-`.
    pub fn open_limited(
        &self,
        tenant: &str,
        guest: &TenantGuest,
        limits: &TenantLimits,
    ) -> Result<TenantVm, Error> {
        // C would cut the name at a NUL, and then two different tenants could end up with one name.
        let tenant = CString::new(tenant).map_err(|_| Error::Refused(Status::InvalidArgument))?;
        let mut status = 0;
        let raw = unsafe {
            ffi::ores_vm_c_open_guest_limited(
                self.0.raw,
                tenant.as_ptr(),
                guest.0.0,
                limits,
                &mut status,
            )
        };
        if raw.is_null() {
            return Err(Error::Refused(Status::from_code(status)));
        }
        Ok(TenantVm(Arc::new(VmOwner {
            raw,
            host: self.0.clone(),
        })))
    }
}

/// A guest library that was admitted. Tenants opened from it keep it loaded.
pub struct TenantGuest(GuestOwner);

/// One tenant: its own memory, actors and limits. Dropping it kills the tenant if it still runs, without waiting.
pub struct TenantVm(Arc<VmOwner>);

impl TenantVm {
    /// `kind` is the index of the actor kind in the guest library.
    pub fn spawn(&self, kind: u32) -> Result<TenantActor, Error> {
        let mut status = 0;
        let raw = unsafe { ffi::ores_vm_c_spawn(self.0.host.raw, self.0.raw, kind, &mut status) };
        if raw.is_null() {
            return Err(Error::Refused(Status::from_code(status)));
        }
        Ok(TenantActor(ActorOwner {
            raw,
            vm: self.0.clone(),
        }))
    }

    /// What it has used so far. Still answers after the tenant has ended, and can wait for a moment while it ends.
    pub fn usage(&self) -> Result<TenantUsage, Error> {
        let mut usage = TenantUsage::default();
        let status = unsafe { ffi::ores_vm_c_usage(self.0.host.raw, self.0.raw, &mut usage) };
        match Status::from_code(status) {
            Status::Ok => Ok(usage),
            status => Err(Error::Refused(status)),
        }
    }

    /// Ends the tenant now, also in the middle of a turn. Does not wait.
    pub fn kill(&self) -> Status {
        Status::from_code(unsafe { ffi::ores_vm_c_kill(self.0.host.raw, self.0.raw) })
    }

    /// Lets the mail that is already queued run, then ends the tenant. Does not wait.
    pub fn begin_shutdown(&self) -> Status {
        Status::from_code(unsafe { ffi::ores_vm_c_begin_shutdown(self.0.host.raw, self.0.raw) })
    }

    /// Blocks until the tenant has ended, its memory is gone, and no thread can be inside it.
    pub fn wait_closed(&self) -> End {
        End::from_code(unsafe { ffi::ores_vm_c_wait_closed(self.0.host.raw, self.0.raw) })
    }
}
impl Drop for TenantVm {
    fn drop(&mut self) {
        self.kill(); // here and not in VmOwner, because an actor may keep that one
    }
}

/// An actor of one tenant. Dropping it only gives up this reference. The actor goes on until it stops or its tenant
/// ends.
pub struct TenantActor(ActorOwner);

impl TenantActor {
    /// Runs one turn and blocks until it ends. Returns the length of the reply. Both buffers are copied, so the guest
    /// never sees memory of this process.
    pub fn call(&self, input: &[u8], reply: &mut [u8]) -> Result<usize, CallError> {
        let Ok(input_length) = u32::try_from(input.len()) else {
            return Err(CallError {
                status: Status::PayloadTooLarge,
                needed: 0,
            });
        };
        let capacity = u32::try_from(reply.len()).unwrap_or(u32::MAX);
        let mut length = 0;
        let status = Status::from_code(unsafe {
            ffi::ores_vm_c_call(
                self.0.vm.host.raw,
                self.0.raw,
                input.as_ptr(),
                input_length,
                reply.as_mut_ptr(),
                capacity,
                &mut length,
            )
        });
        match status {
            Status::Ok => Ok(length as usize),
            status => Err(CallError {
                status,
                needed: length as usize,
            }),
        }
    }

    /// Starts one turn without holding a thread. The input is copied before this returns. The turn runs whether or not
    /// the future is polled or kept, and the future always completes, also if the tenant ends.
    pub fn start(&self, input: &[u8]) -> TenantTurn {
        let host = &self.0.vm.host;
        let refused = |status| TenantTurn::refused(CallError { status, needed: 0 });
        let Ok(input_length) = u32::try_from(input.len()) else {
            return refused(Status::PayloadTooLarge);
        };
        let Some(queue) = host.queue.get_or_init(Queue::new) else {
            return refused(Status::Busy);
        };
        queue.start(|raw, token| {
            Status::from_code(unsafe {
                ffi::ores_vm_c_start(
                    host.raw,
                    self.0.raw,
                    input.as_ptr(),
                    input_length,
                    raw,
                    token,
                )
            })
        })
    }

    /// Lets the mail that is already queued run, then ends the actor. Does not wait.
    pub fn stop(&self) -> Status {
        Status::from_code(unsafe { ffi::ores_vm_c_stop_actor(self.0.vm.host.raw, self.0.raw) })
    }
}
