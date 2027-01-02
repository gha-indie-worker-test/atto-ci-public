namespace Ores.Net.Runtime.Deploy;

/// <summary>One process's hold on a shard. Every new hold of the shard has a greater epoch.</summary>
public readonly record struct AttoDurableShardClaimV1(string Process, int Shard, long Epoch);

/// <param name="Claims">The shards this process has now.</param>
/// <param name="Surplus">Those of them that it should give back, because another process has too few.</param>
/// <param name="Short">This process should have more, but the others still hold them.</param>
public sealed record AttoDurableSharesV1(IReadOnlyList<AttoDurableShardClaimV1> Claims, IReadOnlyList<int> Surplus, bool Short);

/// <summary>
/// A store that several processes use at once, and that also says which of them
/// runs each shard of an actor type.
///
/// <para>A process that does not call <see cref="Share"/> for the time of its
/// lease counts as dead, and the others get its shards. It may be alive, and
/// slow. So the lease protects nothing: that is what the epochs are for. Each
/// write checks the actor epoch and its shared activation's shard claim in the same transaction.</para>
/// </summary>
public interface IAttoDurableShardStoreV1 : IAttoDurableActorStoreV1
{
    /// <summary>
    /// Say that this process is alive, give back shards, and take free ones up to its part. Each
    /// process gets the same number, or one more. The time is the store's.
    /// </summary>
    /// <param name="process">Different for each start of a process.</param>
    /// <exception cref="InvalidOperationException">A live process has divided the keys into another number of shards.</exception>
    AttoDurableSharesV1 Share(string tenant, string domain, string actorType, string process, int shards, TimeSpan lease,
        IReadOnlyList<int> give);

    /// <summary>The process ends: the others can have its shards at once.</summary>
    void Leave(string tenant, string domain, string actorType, string process);

    bool Holds(string tenant, string domain, string actorType, AttoDurableShardClaimV1 claim);

    /// <summary>Like the other Activate, but fails if another process has got the shard.</summary>
    AttoDurableActivationV1 Activate(AttoDurableAddressV1 address, AttoDurableShardClaimV1 claim);

    /// <summary>Changes, at least, when another process has written something. It must be cheap.</summary>
    long Changes();

    /// <summary>The key's messages that have not run, in order.</summary>
    IReadOnlyList<AttoDurableRecordV1> Inbox(AttoDurableAddressV1 address);

    /// <summary>The keys that got a message after the one with this number that has not run, and the number to go on after.</summary>
    (long Last, IReadOnlyList<string> Keys) Arrived(string tenant, string domain, string actorType, long after);

    /// <summary>The keys with a message that has not run or an output that was not delivered.</summary>
    IReadOnlyList<string> Unfinished(string tenant, string domain, string actorType);
}

public sealed unsafe partial class AttoSqliteActorStoreV1 : IAttoDurableShardStoreV1
{
    private const string Type = "tenant=?1 AND workflow=?2 AND run=?3";

    private void CreateShardTables()
    {
        const string type = "tenant TEXT NOT NULL, workflow TEXT NOT NULL, run TEXT NOT NULL";
        Execute($"CREATE TABLE IF NOT EXISTS durable_processes ( {type}, process TEXT NOT NULL, "
            + "shards INTEGER NOT NULL, until_ms INTEGER NOT NULL, lease_ms INTEGER NOT NULL, "
            + "PRIMARY KEY(tenant, workflow, run, process))");
        Execute($"CREATE TABLE IF NOT EXISTS durable_shards ( {type}, shard INTEGER NOT NULL, "
            + "owner TEXT NOT NULL, epoch INTEGER NOT NULL CHECK(epoch > 0), "
            + "PRIMARY KEY(tenant, workflow, run, shard))");
        Execute($"CREATE TABLE IF NOT EXISTS durable_actor_claims ( {type}, node TEXT NOT NULL, "
            + "actor_epoch INTEGER NOT NULL, shard INTEGER NOT NULL, owner TEXT NOT NULL, shard_epoch INTEGER NOT NULL, "
            + "PRIMARY KEY(tenant, workflow, run, node))");
    }

    public AttoDurableSharesV1 Share(string tenant, string domain, string actorType, string process, int shards, TimeSpan lease,
        IReadOnlyList<int> give) => Transaction(() => {
        var time = (long)lease.TotalMilliseconds;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        object[] type = [tenant, domain, actorType];
        // A lease that ends later than it can was made before the clock was set back.
        Change($"DELETE FROM durable_processes WHERE {Type} AND (until_ms<=?4 OR until_ms>?4+lease_ms)", [.. type, now]);
        // Keep epoch rows, but retire even the shards outside a smaller new layout.
        // This process keeps what nobody took while it was late, so its keys go on without a new start.
        Change($"UPDATE durable_shards SET owner='' WHERE {Type} AND owner<>'' "
            + $"AND owner NOT IN (SELECT process FROM durable_processes WHERE {Type}) AND NOT (owner=?4 AND shard<?5)", [.. type, process, (long)shards]);
        Change("INSERT OR REPLACE INTO durable_processes (tenant,workflow,run,process,shards,until_ms,lease_ms) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            [.. type, process, (long)shards, now + time, time]);
        var live = Query($"SELECT process,shards FROM durable_processes WHERE {Type} ORDER BY process", type, row => (Name: row.Text(0), Shards: row.Int(1)));
        foreach (var (name, count) in live)
            if (count != shards)
                throw new InvalidOperationException($"process {name} divides the keys of {actorType} into {count} shards, not {shards}");
        foreach (var shard in give)
            Change($"UPDATE durable_shards SET owner='' WHERE {Type} AND shard=?4 AND owner=?5", [.. type, (long)shard, process]);

        var part = shards / live.Count + (live.FindIndex(p => p.Name == process) < shards % live.Count ? 1 : 0);
        var rows = Query($"SELECT shard,owner,epoch FROM durable_shards WHERE {Type}", type,
            row => (Shard: (int)row.Int(0), Owner: row.Text(1), Epoch: row.Int(2))).ToDictionary(row => row.Shard);
        var claims = new List<AttoDurableShardClaimV1>();
        foreach (var row in rows.Values)
            if (row.Owner == process) claims.Add(new(process, row.Shard, row.Epoch));
        var names = live.Select(p => p.Name).ToHashSet(StringComparer.Ordinal);
        for (var shard = 0; shard < shards && claims.Count < part; shard++) {
            var known = rows.TryGetValue(shard, out var row);
            if (known && names.Contains(row.Owner)) continue;
            var epoch = known ? checked(row.Epoch + 1) : 1;
            Change("INSERT OR REPLACE INTO durable_shards (tenant,workflow,run,shard,owner,epoch) VALUES (?1,?2,?3,?4,?5,?6)",
                [.. type, (long)shard, process, epoch]);
            claims.Add(new(process, shard, epoch));
        }
        return new AttoDurableSharesV1(claims, [.. claims.Select(c => c.Shard).Order().Skip(part)], claims.Count < part);
    });

    public void Leave(string tenant, string domain, string actorType, string process) => Transaction(() => {
        Change($"UPDATE durable_shards SET owner='' WHERE {Type} AND owner=?4", [tenant, domain, actorType, process]);
        return Change($"DELETE FROM durable_processes WHERE {Type} AND process=?4", [tenant, domain, actorType, process]);
    });

    public bool Holds(string tenant, string domain, string actorType, AttoDurableShardClaimV1 claim)
    {
        lock (_gate)
            return Query($"SELECT 1 FROM durable_shards WHERE {Type} AND shard=?4 AND owner=?5 AND epoch=?6",
                [tenant, domain, actorType, (long)claim.Shard, claim.Process, claim.Epoch], _ => true).Count == 1;
    }

    public AttoDurableActivationV1 Activate(AttoDurableAddressV1 a, AttoDurableShardClaimV1 claim) => Transaction(() =>
    {
        if (!Holds(a.Tenant, a.Domain, a.ActorType, claim))
            throw new InvalidOperationException($"another process has shard {claim.Shard}");
        var active = ActivateNow(a);
        Change("INSERT OR REPLACE INTO durable_actor_claims "
            + "(tenant,workflow,run,node,actor_epoch,shard,owner,shard_epoch) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            At(a, active.Epoch, (long)claim.Shard, claim.Process, claim.Epoch));
        return active;
    });

    public long Changes()
    {
        lock (_gate) return Query("PRAGMA data_version", [], row => row.Int(0)).Single();
    }

    public IReadOnlyList<AttoDurableRecordV1> Inbox(AttoDurableAddressV1 address)
    {
        lock (_gate) return Inbox(address, -1);
    }

    public (long Last, IReadOnlyList<string> Keys) Arrived(string tenant, string domain, string actorType, long after)
    {
        lock (_gate) {
            var found = Query($"SELECT sequence,node FROM durable_inbox WHERE sequence>?4 AND consumed=0 AND {Type} ORDER BY sequence",
                [tenant, domain, actorType, after], row => (Sequence: row.Int(0), Key: row.Text(1)));
            return found.Count == 0 ? (after, []) : (found[^1].Sequence, [.. found.Select(one => one.Key).Distinct()]);
        }
    }

    public IReadOnlyList<string> Unfinished(string tenant, string domain, string actorType)
    {
        lock (_gate)
            return Query($"SELECT node FROM durable_inbox WHERE {Type} AND consumed=0 UNION "
                + $"SELECT node FROM durable_outbox WHERE {Type} AND receipt_id IS NULL", [tenant, domain, actorType], row => row.Text(0));
    }
}
