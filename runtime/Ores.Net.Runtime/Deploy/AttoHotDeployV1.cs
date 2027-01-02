namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// .NET host port of the portable hot-deploy contract v1
/// (atto-common-source contracts/v1/hot-deploy; atto-spec
/// architecture/actor-deployment-api-v1.md). Decisions are exactly those of
/// stdlib/core/deploy_route.atto; bucket-vectors-v1.txt is normative and
/// vendored in contracts/atto-hot-deploy-v1.
/// </summary>
public static class AttoDeployRouteV1
{
    // Shared deployment ABI status codes (contract README; LLVM AttoActorDeployV1.h).
    public const int Ok = 0;
    public const int InvalidArtifact = 1;
    public const int Incompatible = 2;
    public const int StaleEpoch = 3;
    public const int Busy = 4;
    public const int NoCandidate = 5;
    public const int BadMember = 6;
    public const int InvalidArgument = 7;
    public const int ResourceLimit = 8;
    /// <summary>Schema-changing candidate has no reverse migrator (v1): promote-all or abort-before-routing.</summary>
    public const int RollbackUnavailable = 9;
    /// <summary>The member may not take new work: stopped, or on a fenced or failed candidate.</summary>
    public const int NoEligibleRoute = 10;
    /// <summary>The operation ID already belongs to a different request.</summary>
    public const int OperationConflict = 11;
    /// <summary>The operation ID was used up and its receipt is gone; it will not run.</summary>
    public const int ReceiptExpired = 12;
    /// <summary>No record of the operation here, e.g. its ID predates a restart. Inspect before resending.</summary>
    public const int OutcomeUnknown = 13;

    public const int Buckets = 10_000;

    /// <summary>Exclusive bound of deploy_generation_next.</summary>
    public const long GenerationLimit = 9_223_372_036_854_775_806L;

    internal static ulong SplitMix64(ulong x)
    {
        unchecked
        {
            ulong z = x + 0x9e3779b97f4a7c15UL;
            z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9UL;
            z = (z ^ (z >> 27)) * 0x94d049bb133111ebUL;
            return z ^ (z >> 31);
        }
    }

    /// <summary>deploy_bucket_v1: splitmix64(key XOR salt) mod 10000.</summary>
    public static int Bucket(ulong salt, ulong key) => (int)(SplitMix64(key ^ salt) % Buckets);

    /// <summary>The key of a text: the first 8 bytes of the SHA-256 of its UTF-8
    /// bytes, most significant first. An <c>int</c> is its own key.</summary>
    public static ulong TextKey(string text) =>
        System.Buffers.Binary.BinaryPrimitives.ReadUInt64BigEndian(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(text)));

    public static bool BpsValid(long bps) => bps >= 0 && bps <= Buckets;

    /// <summary>Out-of-range inputs never route to the candidate (fail closed).</summary>
    public static bool RoutesToCandidate(long bucket, long bps) =>
        bucket >= 0 && bucket < Buckets && bps >= 0 && bps <= Buckets && bucket < bps;

    /// <summary>Next generation, or -1 when exhausted or invalid. Never wraps.</summary>
    public static long GenerationNext(long generation) =>
        generation < 1 || generation >= GenerationLimit ? -1 : generation + 1;

    public static bool EpochAccepts(long expected, long current) => expected >= 1 && expected == current;

    /// <summary>
    /// Code-only (same-heap) swap: identical field count, state schema, DATA
    /// protocol and nonzero parent CONTROL contract; neither image suspending.
    /// </summary>
    public static bool CodeAbiCompatible(long fieldsA, long schemaA, long protocolA, long controlA, long flagsA,
                                         long fieldsB, long schemaB, long protocolB, long controlB, long flagsB) =>
        fieldsA >= 1 && fieldsA == fieldsB
        && schemaA == schemaB && protocolA == protocolB
        && controlA != 0 && controlA == controlB
        && flagsA == 0 && flagsB == 0;
}

/// <summary>
/// Port of stdlib/alloc/code_lease.atto (CodeImageLedger); conformance:
/// lease-vectors-v1.json. Leases pin images that may still execute; cohort
/// references pin images a cohort may route to. Retirement needs both at zero
/// and is terminal. Counters fail closed at 2^32 - 1.
/// </summary>
public sealed class AttoCodeImageLedgerV1
{
    public const long CounterLimit = 4_294_967_295L;

    private readonly object _gate = new();
    private long _leases;
    private long _references;
    private bool _retired;

    private AttoCodeImageLedgerV1(long imageId) => Id = imageId;

    /// <summary>A ledger for <paramref name="id"/>, or an unusable one (image id 0) when id &lt; 1.</summary>
    public static AttoCodeImageLedgerV1 Open(long id) => new(id < 1 ? 0 : id);

    public long Id { get; }
    public long LeaseCount { get { lock (_gate) return _leases; } }
    public long ReferenceCount { get { lock (_gate) return _references; } }
    public bool IsRetired { get { lock (_gate) return _retired; } }

    public bool RetireAdmissible()
    {
        lock (_gate) return Id >= 1 && !_retired && _leases == 0 && _references == 0;
    }

    public long AcquireLease()
    {
        lock (_gate)
        {
            if (Id < 1 || _retired || _leases >= CounterLimit) return -1;
            return ++_leases;
        }
    }

    /// <summary>Remaining count, or -1 on underflow (reported, not absorbed).</summary>
    public long ReleaseLease()
    {
        lock (_gate)
        {
            if (_leases <= 0) return -1;
            return --_leases;
        }
    }

    public long AddReference()
    {
        lock (_gate)
        {
            if (Id < 1 || _retired || _references >= CounterLimit) return -1;
            return ++_references;
        }
    }

    public long DropReference()
    {
        lock (_gate)
        {
            if (_references <= 0) return -1;
            return --_references;
        }
    }

    /// <summary>Ok: retired, may unload. Busy: leased/referenced. InvalidArgument: unusable or already retired.</summary>
    public int Retire()
    {
        lock (_gate)
        {
            if (Id < 1 || _retired) return AttoDeployRouteV1.InvalidArgument;
            if (_leases != 0 || _references != 0) return AttoDeployRouteV1.Busy;
            _retired = true;
            return AttoDeployRouteV1.Ok;
        }
    }
}

/// <summary>
/// Port of stdlib/std/deployment.atto (CohortRouting): stage, set_traffic,
/// promote, abort and the restart routing rule (a restarted incarnation is
/// spawned from the image routed for its bucket now). Check order matches the
/// shared module so every backend reports the same failure first.
/// </summary>
public sealed class AttoCohortRoutingV1
{
    private readonly object _gate = new();
    private long _stable;
    private long _candidate;
    private long _bps;
    private bool _migrates;
    private bool _returns;
    private long _migrationBudget = long.MaxValue; // staged-byte reservation per member; MaxValue = none
    private long _epoch = 1;

    private AttoCohortRoutingV1(long stable) => _stable = stable;

    public static AttoCohortRoutingV1 Open(long stable) => new(stable);

    internal static AttoCohortRoutingV1 OpenAtEpoch(long stable, long epoch) => new(stable) { _epoch = epoch };

    public long RoutingEpoch { get { lock (_gate) return _epoch; } }
    public long TrafficBps { get { lock (_gate) return _bps; } }
    public long Stable { get { lock (_gate) return _stable; } }
    public long Candidate { get { lock (_gate) return _candidate; } }
    public bool CandidateMigrates { get { lock (_gate) return _migrates; } }
    /// <summary>The staged schema change has a written way back to the stable image.</summary>
    public bool CandidateReturns { get { lock (_gate) return _returns; } }

    /// <summary>Per-member staged-byte budget a routed migrating member passes to
    /// <c>OresVmHost.MigrateActorStateV1(..., budgetBytes)</c> (atto-cbc21 HU14; LLVM
    /// <c>atto_actor_cohort_set_migration_budget_v1</c>). <see cref="long.MaxValue"/> = unlimited.
    /// A refused migration (NoMemory) keeps the member on its old heap and route and
    /// reports it unhealthy.</summary>
    public long MigrationBudget { get { lock (_gate) return _migrationBudget; } }

    /// <summary>Set the per-member migration budget. 0 (or negative) is InvalidArgument;
    /// the routing epoch does not advance (same as the LLVM cohort).</summary>
    public int SetMigrationBudget(long bytes)
    {
        if (bytes <= 0) return AttoDeployRouteV1.InvalidArgument;
        lock (_gate) _migrationBudget = bytes;
        return AttoDeployRouteV1.Ok;
    }

    public long MemberImage(long bucket)
    {
        lock (_gate)
            return _candidate != 0 && AttoDeployRouteV1.RoutesToCandidate(bucket, _bps) ? _candidate : _stable;
    }

    public long RestartImage(long bucket) => MemberImage(bucket);

    public int Stage(long image, bool compatible)
    {
        lock (_gate)
        {
            if (_candidate != 0) return AttoDeployRouteV1.Busy;
            if (image < 1 || image == _stable || !compatible) return AttoDeployRouteV1.Incompatible;
            _candidate = image;
            _migrates = false;
            _returns = false;
            return AttoDeployRouteV1.Ok;
        }
    }

    /// <summary>Stage a candidate whose state schema differs; <paramref name="derivable"/> is the caller's
    /// verified migration result. Promote-all or abort-before-routing (status 9), unless the change
    /// <paramref name="returns"/>: members can migrate back.</summary>
    public int StageMigrating(long image, bool compatible, bool derivable, bool returns = false)
    {
        lock (_gate)
        {
            if (_candidate != 0) return AttoDeployRouteV1.Busy;
            if (image < 1 || image == _stable || !compatible || !derivable) return AttoDeployRouteV1.Incompatible;
            _candidate = image;
            _migrates = true;
            _returns = returns;
            return AttoDeployRouteV1.Ok;
        }
    }

    public int SetTraffic(long bps, long expected)
    {
        lock (_gate)
        {
            if (!AttoDeployRouteV1.BpsValid(bps)) return AttoDeployRouteV1.InvalidArgument;
            if (!AttoDeployRouteV1.EpochAccepts(expected, _epoch)) return AttoDeployRouteV1.StaleEpoch;
            if (bps > 0 && _candidate == 0) return AttoDeployRouteV1.NoCandidate;
            long next = AttoDeployRouteV1.GenerationNext(_epoch);
            if (next < 0) return AttoDeployRouteV1.ResourceLimit;
            if (_migrates && !_returns && ((bps != 0 && bps != AttoDeployRouteV1.Buckets) || bps < _bps))
                return AttoDeployRouteV1.RollbackUnavailable;
            _bps = bps;
            _epoch = next;
            return AttoDeployRouteV1.Ok;
        }
    }

    public int Promote(long expected)
    {
        lock (_gate)
        {
            if (!AttoDeployRouteV1.EpochAccepts(expected, _epoch)) return AttoDeployRouteV1.StaleEpoch;
            if (_candidate == 0) return AttoDeployRouteV1.NoCandidate;
            if (_bps != AttoDeployRouteV1.Buckets) return AttoDeployRouteV1.Busy;
            long next = AttoDeployRouteV1.GenerationNext(_epoch);
            if (next < 0) return AttoDeployRouteV1.ResourceLimit;
            _stable = _candidate;
            _candidate = 0;
            _migrates = _returns = false;
            _bps = 0;
            _epoch = next;
            return AttoDeployRouteV1.Ok;
        }
    }

    public int Abort(long expected)
    {
        lock (_gate)
        {
            if (!AttoDeployRouteV1.EpochAccepts(expected, _epoch)) return AttoDeployRouteV1.StaleEpoch;
            if (_candidate == 0) return AttoDeployRouteV1.NoCandidate;
            if (_bps != 0) return AttoDeployRouteV1.Busy;
            long next = AttoDeployRouteV1.GenerationNext(_epoch);
            if (next < 0) return AttoDeployRouteV1.ResourceLimit;
            _candidate = 0;
            _migrates = _returns = false;
            _epoch = next;
            return AttoDeployRouteV1.Ok;
        }
    }
}
