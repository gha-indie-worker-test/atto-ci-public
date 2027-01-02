namespace Ores.Net.Runtime.Deploy;

/// <summary>How a process takes its part of the shards.</summary>
/// <param name="Process">A name for messages and for reading the store. It need not be unique.</param>
/// <param name="Lease">
/// After this time without <see cref="AttoDurableKeyedActorsV1.ShareAsync"/> the other processes count
/// this one as dead: 10 seconds if it is not told.
/// </param>
public sealed record AttoDurableShareV1(string Process, TimeSpan? Lease = null);

/// <summary>Several processes, one store: which of them runs each shard.</summary>
public sealed partial class AttoDurableKeyedActorsV1
{
    private sealed class Sharing
    {
        public required IAttoDurableShardStoreV1 Store;
        /// <summary>Another one for each table, so that a restarted process does not take its predecessor for itself.</summary>
        public required string Process;
        public required TimeSpan Lease;
        /// <summary>Held by the call that talks to the store. It guards the rest.</summary>
        public readonly SemaphoreSlim Turn = new(1, 1);
        public IReadOnlyList<int> Surplus = [];
        public bool Short;
        public long Changes = -1, Read, RenewAt, RetryAt;
        /// <summary>Until this time the others leave us our shards. By a clock that is never set.</summary>
        public long Until;
        public volatile IReadOnlyList<int> Mine = [];

        public static Sharing Of(AttoDurableShareV1 share, IAttoDurableActorStoreV1 store)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(share.Process);
            var lease = share.Lease ?? TimeSpan.FromSeconds(10);
            ArgumentOutOfRangeException.ThrowIfLessThan(lease, TimeSpan.FromMilliseconds(100), nameof(share));
            ArgumentOutOfRangeException.ThrowIfGreaterThan(lease, TimeSpan.FromHours(1), nameof(share));
            return new() {
                Store = store as IAttoDurableShardStoreV1 ?? throw new ArgumentException("this store cannot be shared", nameof(store)),
                Process = $"{share.Process}/{Guid.NewGuid():N}", Lease = lease
            };
        }
    }

    private readonly Sharing? _share;

    /// <summary>Under the shard's lock: this process may run the shard's messages.</summary>
    private bool Runs(Shard s) =>
        !_closed && (_share is null || s.Claim is not null && Environment.TickCount64 < Volatile.Read(ref _share.Until));

    /// <summary>
    /// Say that this process is alive, take and give back shards, and look for messages that other
    /// processes accepted. Any process may accept a message; the one that has the key's shard runs it.
    ///
    /// <para>Call it in the loop that calls <see cref="DispatchNextAsync"/>, also when there is nothing
    /// to do, since the table has no thread for it. Most calls only ask the store if something changed.
    /// If the calls stop for the time of the lease, the others take the shards. That is safe also when
    /// this process was only slow: it can then save nothing more for them, and
    /// <see cref="DispatchNextAsync"/> returns <see cref="AttoDurableStatusV1.NotOwner"/>.</para>
    ///
    /// <para>After the death of a process its messages run on others once the lease has ended. A key
    /// that had stopped there is tried again.</para>
    /// </summary>
    /// <returns>The shards of this process.</returns>
    /// <exception cref="InvalidOperationException">
    /// The store failed, or a live process has another number of shards. Calling again is right.
    /// </exception>
    public async ValueTask<IReadOnlyList<int>> ShareAsync()
    {
        if (_share is not { } share) throw new InvalidOperationException("the table was made without a share");
        if (_closed || !await share.Turn.WaitAsync(0).ConfigureAwait(false)) return share.Mine;
        try {
            Use();
            // Before anything is read, so that nothing can be missed.
            var changes = share.Store.Changes();
            var changed = changes != share.Changes;
            var now = Environment.TickCount64;
            if (now >= share.RenewAt || share.Surplus.Count != 0 || (share.Short && changed && now >= share.RetryAt))
                await RenewAsync(share).ConfigureAwait(false);
            if (changed) {
                var (last, keys) = share.Store.Arrived(_tenant, _domain, _actorType, share.Read);
                Wake(keys);
                (share.Read, share.Changes) = (last, changes);
            }
            return share.Mine;
        }
        finally { share.Turn.Release(); }
    }

    private async ValueTask RenewAsync(Sharing share)
    {
        for (var again = true; again;) {
            var give = new List<int>();
            foreach (var shard in share.Surplus) {
                var s = _shards[shard];
                Tenure tenure;
                lock (s) tenure = s.Tenure;
                if (!await tenure.Turn.WaitAsync(0).ConfigureAwait(false)) {
                    // Its message ends first. No new one starts, so a later call succeeds.
                    Volatile.Write(ref tenure.HeldUntil, Environment.TickCount64 + HoldMilliseconds);
                    continue;
                }
                try { lock (s) Lose(s); }
                finally { tenure.Turn.Release(); }
                give.Add(shard);
            }
            if (share.Surplus.Count != 0 && give.Count == 0 && Environment.TickCount64 < share.RenewAt) return;
            var before = Environment.TickCount64;
            var result = share.Store.Share(_tenant, _domain, _actorType, share.Process, _shards.Length, share.Lease, give);
            var lease = (long)share.Lease.TotalMilliseconds;
            Volatile.Write(ref share.Until, before + lease);
            (share.RenewAt, share.RetryAt) = (before + lease / 3, before + lease / 50);
            var claims = result.Claims.ToDictionary(claim => claim.Shard);
            var gained = false;
            for (var i = 0; i < _shards.Length; i++) lock (_shards[i]) {
                var s = _shards[i];
                AttoDurableShardClaimV1? claim = claims.TryGetValue(i, out var mine) ? mine : null;
                if (s.Claim == claim) continue;
                if (s.Claim is not null) Lose(s);
                if (_closed) return;
                s.Claim = claim;
                gained |= claim is not null;
            }
            share.Mine = [.. claims.Keys.Order()];
            if (gained) Wake(share.Store.Unfinished(_tenant, _domain, _actorType));
            again = share.Surplus.Count == 0 && result.Surplus.Count != 0;
            (share.Surplus, share.Short) = (result.Surplus, result.Short);
        }
    }

    /// <summary>This process has the shard now. Another one may take it at any time.</summary>
    public bool Runs(int shard)
    {
        var s = _shards[shard];
        lock (s) return Runs(s);
    }

    private void Wake(IReadOnlyList<string> keys)
    {
        foreach (var key in keys) {
            var s = _shards[ShardOf(key)];
            lock (s) if (s.Claim is not null && !s.Stopped.ContainsKey(key)) s.Schedule(key);
        }
    }

    /// <summary>Under the shard's lock. A message that runs is abandoned: nothing of it is saved here.</summary>
    private static void Lose(Shard s)
    {
        Replace(s, s.Tenure.Owner);
        s.Forget();
        s.Claim = null;
    }

    /// <summary>
    /// Under the shard's lock. If another process has taken the shard, that is why the key failed, and
    /// nothing is wrong with it.
    /// </summary>
    private AttoDurableTurnV1 StopOrLose(Shard s, Tenure tenure, string key, Exception failure)
    {
        try {
            if (_share is not null && (s.Claim is not { } claim || !_share.Store.Holds(_tenant, _domain, _actorType, claim))) {
                Lose(s);
                return new(AttoDurableStatusV1.NotOwner, key);
            }
        }
        catch (InvalidOperationException) { } // the store fails: the key stops, like in any other failure
        return Stop(s, tenure, key, failure);
    }

    private void LeaveOthers()
    {
        try { _share?.Store.Leave(_tenant, _domain, _actorType, _share.Process); }
        catch (InvalidOperationException) { } // the others wait for the end of the lease, then
    }
}
