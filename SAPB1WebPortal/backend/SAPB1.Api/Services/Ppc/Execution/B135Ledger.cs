namespace SAPB1.Api.Services.Ppc.Execution;

/// <summary>
/// Company-wide shared-tank event ledger (ST-17 and similar). Pure calculation, no I/O.
/// Events are replayed in time order. Receipts and openings add mass to a lot; a withdrawal takes mass out of every lot
/// currently in the tank in proportion to its share (uniform mixing), and that split is labelled Allocated, not measured.
/// A lot whose split is not known (for example "134+135") stays one lot and is never divided.
/// A withdrawal that would take the balance below zero is an error. Level readings never change the book balance; they are
/// compared with it through the approved calibration.
/// </summary>
public static class B135Ledger
{
    public record Ev(int Id, DateTimeOffset At, string Kind, decimal? Mass, decimal? Level, string? Lot, int? WorkOrderId, string? Destination, string? TransferRef, string Status);
    public record Allocation(string Lot, decimal Kg);
    public record Step(int EventId, DateTimeOffset At, string Kind, decimal Kg, string? Lot, string? Destination, int? WorkOrderId, decimal BalanceAfter, List<Allocation> From, List<Allocation> Contents);
    public record LevelCheck(int EventId, DateTimeOffset At, decimal LevelCm, decimal? CalibratedKg, decimal BookKg, decimal? DifferenceKg, string Note);
    public record Result(List<Step> Steps, List<LevelCheck> Levels, decimal Balance, List<Allocation> Contents, List<string> Errors);
    public record Down(string Destination, int? WorkOrderId, decimal Kg);
    public record Trace(string Subject, List<Allocation> Sources, List<Down> Downstream);

    /// <summary>Kg for a level from a calibration. Null when the level is outside the calibrated range.</summary>
    public static decimal? Calibrate(decimal level, decimal? kgPerCm, IReadOnlyList<(decimal Cm, decimal Kg)>? table)
    {
        if (table is { Count: >= 2 })
        {
            var t = table.OrderBy(p => p.Cm).ToList();
            if (level < t[0].Cm || level > t[^1].Cm) return null;
            for (var i = 1; i < t.Count; i++)
                if (level <= t[i].Cm)
                {
                    var (c0, k0) = t[i - 1]; var (c1, k1) = t[i];
                    return c1 == c0 ? k1 : Math.Round(k0 + (k1 - k0) * (level - c0) / (c1 - c0), 3);
                }
        }
        return kgPerCm is > 0 ? Math.Round(level * kgPerCm.Value, 3) : null;
    }

    public static Result Replay(IEnumerable<Ev> events, decimal? kgPerCm = null, IReadOnlyList<(decimal Cm, decimal Kg)>? table = null)
    {
        var lots = new List<(string Lot, decimal Kg)>();
        var steps = new List<Step>(); var levels = new List<LevelCheck>(); var errors = new List<string>();
        decimal Total() => lots.Sum(l => l.Kg);
        List<Allocation> Snapshot() => lots.Where(l => l.Kg > 0).Select(l => new Allocation(l.Lot, l.Kg)).ToList();
        foreach (var e in events.Where(e => e.Status != "Voided").OrderBy(e => e.At).ThenBy(e => e.Id))
        {
            if (e.Kind is "Reference") continue;                         // handwritten reference figures never move the book
            if (e.Status == "Unverified") continue;                      // unverified scans never move the book
            if (e.Kind == "Level")
            {
                if (e.Level is null) { errors.Add($"Event {e.Id}: level reading without a level."); continue; }
                var cal = Calibrate(e.Level.Value, kgPerCm, table);
                levels.Add(new(e.Id, e.At, e.Level.Value, cal, Total(), cal is null ? null : cal - Total(),
                    cal is null ? "No approved calibration covers this level, so no mass is derived." : "Calibrated mass compared with the book balance; the book is not changed."));
                continue;
            }
            if (e.Mass is not > 0) { errors.Add($"Event {e.Id}: {e.Kind} needs a positive mass."); continue; }
            var lot = string.IsNullOrWhiteSpace(e.Lot) ? "(unlabelled)" : e.Lot!.Trim();
            if (e.Kind is "Opening" or "Receipt")
            {
                var i = lots.FindIndex(l => l.Lot == lot);
                if (i >= 0) lots[i] = (lot, lots[i].Kg + e.Mass.Value); else lots.Add((lot, e.Mass.Value));
                steps.Add(new(e.Id, e.At, e.Kind, e.Mass.Value, lot, null, e.WorkOrderId, Total(), new(), Snapshot()));
            }
            else if (e.Kind == "Withdrawal")
            {
                var total = Total();
                if (e.Mass.Value > total + 0.0005m)
                {
                    errors.Add($"Event {e.Id} at {e.At:u}: withdrawal of {e.Mass:0.###} kg exceeds the {total:0.###} kg in the tank.");
                    continue;
                }
                var take = new List<Allocation>(); decimal given = 0, cumulative = 0;
                for (var i = 0; i < lots.Count; i++)
                {
                     // Round cumulative mass so many small lots cannot over-allocate the withdrawal.
                    cumulative += lots[i].Kg;
                    var target = i == lots.Count - 1 ? e.Mass.Value : Math.Round(cumulative * e.Mass.Value / total, 3, MidpointRounding.AwayFromZero);
                    var share = Math.Max(0, target - given);
                    share = Math.Min(share, lots[i].Kg);
                    if (share > 0) take.Add(new(lots[i].Lot, share));
                    lots[i] = (lots[i].Lot, lots[i].Kg - share); given += share;
                }
                lots.RemoveAll(l => l.Kg <= 0.0004m);
                steps.Add(new(e.Id, e.At, e.Kind, e.Mass.Value, null, e.Destination, e.WorkOrderId, Total(), take, Snapshot()));
            }
        }
        return new(steps, levels, Total(), Snapshot(), errors);
    }

    /// <summary>Reverse (destination to source) and forward (lot to destinations) traceability.</summary>
    public static Trace TraceOf(Result r, string subject)
    {
        var s = subject.Trim();
        var srcs = r.Steps.Where(x => x.Kind == "Withdrawal" && string.Equals(x.Destination, s, StringComparison.OrdinalIgnoreCase))
            .SelectMany(x => x.From).GroupBy(a => a.Lot).Select(g => new Allocation(g.Key, g.Sum(a => a.Kg))).ToList();
        var down = r.Steps.Where(x => x.Kind == "Withdrawal" && x.From.Any(a => a.Lot == s))
            .Select(x => new Down(x.Destination ?? "(unlabelled)", x.WorkOrderId, x.From.Where(a => a.Lot == s).Sum(a => a.Kg))).ToList();
        return new(s, srcs, down);
    }
}

