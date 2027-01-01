namespace Ores.Net.Runtime;

/// <summary>What the keyed shard table needs to move an idle actor to another isolate.</summary>
public sealed partial class OresVmHost
{
    /// <summary>
    /// Copy an idle actor's state words, as the fields that would configure an
    /// equal actor. Busy while a turn or pump is live, or while the actor holds
    /// a resource, a durable lock or a child: it could not be retired after a move.
    /// </summary>
    internal AttoActorStateUpgradeStatus SnapshotActorForHandoffV1(
        IsolateHandle handle, ActorTicket actor, string descriptor, out ActorStateField[] state)
    {
        state = [];
        lock (_gate) {
            var status = CheckActorStateUpgradeAdmission(handle, actor, descriptor, out _);
            if (status != AttoActorStateUpgradeStatus.Ok) return status;
            var tenant = Check(handle);
            if (tenant.PinsByActor[actor] != 0 ||
                tenant.Durable.HasActor(new DurableLockQueues.ActorKey(actor.Id, actor.Epoch)) ||
                tenant.SupervisorTerminals.Values.Any(child => ReferenceEquals(child.Parent, actor)))
                return AttoActorStateUpgradeStatus.Busy;
            state = new ActorStateField[actor.StateKinds!.Length];
            for (var i = 0; i < state.Length; ++i) {
                var word = LoadActorStateWord(actor, i);
                state[i] = actor.StateKinds[i] == ActorStateScalarKind.Int64
                    ? new(ActorStateScalarKind.Int64, Int64Default: word)
                    : new(ActorStateScalarKind.Boolean, BooleanDefault: word != 0);
            }
            return status;
        }
    }

    /// <summary>
    /// Admit one dispatch message, or return false when the mailbox or a mail
    /// quota is full. Any other refusal throws, as Enqueue does.
    /// </summary>
    internal bool TryEnqueueScheduledActor(ActorScheduler scheduler, IsolateHandle isolate, ActorTicket actor)
    {
        lock (_gate) {
            var tenant = Check(isolate);
            CheckActor(tenant, actor);
            if (tenant.Phase == Phase.Running && (!actor.Mailbox.HasDispatchRoom
                || tenant.QueuedMailRecords >= tenant.MailRecordLimit
                || _queuedMailRecords >= _maxQueuedMailRecords)) return false;
            EnqueueScheduledActor(scheduler, isolate, actor);
            return true;
        }
    }

    internal ActorTicket[] ActorsForTest(IsolateHandle isolate)
    {
        lock (_gate) return Check(isolate).Actors.Values.ToArray();
    }
}
