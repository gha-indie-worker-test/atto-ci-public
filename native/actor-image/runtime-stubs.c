/*
 * .NET's native compiler makes every exported function announce itself to the
 * .NET runtime, so that a garbage collection can stop its thread. An actor
 * image has no runtime and holds no managed reference, so there is nothing to
 * announce. The program that loads the image does its own bookkeeping around
 * the call.
 */
int RhpTrapThreads = 0;
void RhpReversePInvoke(void *frame) { (void)frame; }
void RhpReversePInvokeReturn(void *frame) { (void)frame; }
void RhpGcPoll(void) { }
