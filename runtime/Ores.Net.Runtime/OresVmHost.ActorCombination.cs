namespace Ores.Net.Runtime;

using Probe = SelectableI64Channel.PolicyCombinationProbe;

public sealed partial class OresVmHost
{
    // Trusted host state-machine adapter. Logical authorization is supplied
    // by the existing pump's fresh dispatch scope. The producer/timer only
    // settles readiness, never calls this method or executes the result body.
    internal sealed class ActorCombinationOperation
    {
        private readonly SelectContinuationFence _fence;
        private readonly PolicyCombinationWaitV1 _wait;
        private readonly PolicyCombinationTimerQueueV1 _timers;
        private PolicyCombinationTimerQueueV1.Registration? _registration;
        private bool _retired;

        internal ActorCombinationOperation(SelectableI64Channel[] channels, int quorum,
            ReadyPolicyStateV1.Config config, int capacity, SelectContinuationFence fence,
            PolicyCombinationTimerQueueV1 timers)
        {
            _fence = fence;
            _timers = timers;
            _wait = new PolicyCombinationWaitV1(channels, quorum, config, capacity, fence, true);
        }

        private void CheckOwner(ActorDispatchScope scope)
        {
            if (_retired)
                throw new InvalidOperationException("retired combination operation");
            scope.CheckCombinationOwner(this);
        }

        internal ActorPumpStep? Await(ActorDispatchScope scope,
            Func<ActorDispatchScope, Probe.Outcome, ActorPumpStep?> onResult)
        {
            ArgumentNullException.ThrowIfNull(onResult);
            CheckOwner(scope);
            try { _wait.Begin(); }
            catch (InvalidOperationException) when (_fence.Closed)
            { throw new ScheduledActorTurnCancelledException(); }
            return Advance(scope, onResult);
        }

        private ActorPumpStep? Advance(ActorDispatchScope scope,
            Func<ActorDispatchScope, Probe.Outcome, ActorPumpStep?> onResult)
        {
            CheckOwner(scope);
            _registration?.Cancel();
            _registration = null;
            var outcome = _wait.Pump(_timers.Now);
            if (outcome.Status == Probe.Kind.Cancelled)
                throw new ScheduledActorTurnCancelledException();
            if (outcome.Status != Probe.Kind.Miss)
                return onResult(scope, outcome);

            // Deadline is advisory; channel readiness may win before it.
            // A previously claimed callback is fenced by its exact old token.
            if (_wait.Deadline is { } token)
                _registration = _timers.Arm(_wait, token);
            return new ActorPumpStep(_wait.Readiness, next => Advance(next, onResult));
        }

        // Only after the segment physically returns (or a suspended ticket
        // is discarded). Neither cancellation nor disposal runs guest code.
        internal void Retire()
        {
            if (_retired) return;
            _retired = true;
            _registration?.Cancel();
            _registration = null;
            _wait.Dispose();
        }
    }
}
