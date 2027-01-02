namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    private static int AllocateChannelTransfer(ChannelPair pair)
    {
        int id = ++pair.Issued;
        if (id >= pair.Transfers.Length)
            throw new InvalidOperationException("Compiled channel transfer budget exhausted");
        return id;
    }

    private static bool PreferSelectWrite(ChannelPair pair, int selection) =>
        (pair.Transfers[selection].SelectFlags & SelectFirst) != 0
            ? (pair.Transfers[selection].SelectFlags & SelectWriteFirst) != 0
            : pair.PreferSelectWrite;

    private static bool MatchingSelectionHeads(ChannelPair pair, out int selection)
    {
        selection = pair.Reads.Count == 0 ? 0 : pair.Transfers[pair.Reads[0]].Selection;
        return selection != 0 && pair.Writes.Count != 0 &&
            pair.Transfers[pair.Writes[0]].Selection == selection;
    }

    private static int FindRendezvousPeer(ChannelPair pair, List<int> queue, int selection)
    {
        foreach (int id in queue)
            if (pair.Transfers[id].Selection != selection) return id;
        return 0;
    }

    private static void CompleteChannelTransfer(ChannelPair pair, int id, long value,
        Exception? failure, bool publish)
    {
        ref var transfer = ref pair.Transfers[id];
        if (transfer.Selection == 0)
        {
            transfer.Settle(value, failure);
            if (publish) transfer.Publish(id);
            return;
        }

        int selection = transfer.Selection;
        ref var group = ref pair.Transfers[selection];
        bool read = transfer.Read;
        long result = read && (group.SelectFlags & SelectReadValue) != 0
            ? value : transfer.Projection;
        // The commit and revocation occur on the same serialized pump turn.
        // No successor can observe a winner with either losing arm live.
        CompleteChannelSelection(pair, selection, id, result, failure);
        pair.PreferSelectWrite = read;
    }

    private static void CompleteChannelSelection(ChannelPair pair, int selection, int winner,
        long result, Exception? failure)
    {
        ref var group = ref pair.Transfers[selection];
        if (group.ReadArm != 0)
        {
            if (group.ReadArm != winner && pair.Reads.Remove(group.ReadArm)) pair.SelectLosers++;
            pair.Transfers[group.ReadArm] = default;
        }
        if (group.WriteArm != 0)
        {
            if (group.WriteArm != winner && pair.Writes.Remove(group.WriteArm)) pair.SelectLosers++;
            pair.Transfers[group.WriteArm] = default;
        }
        group.Settle(result, failure);
        pair.SelectWinners++;
        group.Publish(selection);
    }

    private static void SubmitChannelSelect(Owner owner, ulong operand)
    {
        var frame = owner.Channel!;
        var pair = frame.Pair;
        int receipt = RequireReceipt(operand >> 8);
        ulong flags = operand & byte.MaxValue;
        if ((flags & SelectArmMask) == 0 ||
                (flags & ~(SelectArmMask | SelectReadValue | SelectFirst | SelectWriteFirst)) != 0)
            throw new InvalidOperationException("Invalid compiled channel select plan");

        var receipts = frame.Receipts ??= new int[MaxSuspensionSteps + 1];
        if (receipts[receipt] != 0)
            throw new InvalidOperationException("Compiled channel receipt already registered");
        int selection = AllocateChannelTransfer(pair);
        receipts[receipt] = selection;
        ref var group = ref pair.Transfers[selection];
        group = new ChannelTransfer(owner, read: true, blocking: false, value: 0) { SelectFlags = flags };
        if ((flags & SelectRead) != 0)
        {
            int id = AllocateChannelTransfer(pair);
            group.ReadArm = id;
            pair.Transfers[id] = new ChannelTransfer(owner, read: true, blocking: false, value: 0)
                { Selection = selection, Projection = frame.Slots[SelectReadSlot] };
            pair.Reads.Add(id);
        }
        if ((flags & SelectWrite) != 0)
        {
            int id = AllocateChannelTransfer(pair);
            group.WriteArm = id;
            pair.Transfers[id] = new ChannelTransfer(owner, read: false, blocking: false, value: frame.Slots[0])
                { Selection = selection, Projection = frame.Slots[SelectWriteSlot] };
            pair.Writes.Add(id);
        }

        // Both arms are visible before the pump probes either one.
        ProgressChannel(pair);
        if (!group.Done && (flags & SelectDefault) != 0)
            CompleteChannelSelection(pair, selection, 0, frame.Slots[SelectDefaultSlot], null);
    }
}
