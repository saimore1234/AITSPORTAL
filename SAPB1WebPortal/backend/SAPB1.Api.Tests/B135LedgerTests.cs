using SAPB1.Api.Services.Ppc.Execution;
using Xunit;

public class B135LedgerTests
{
    static readonly DateTimeOffset T0 = new(2026, 12, 19, 0, 0, 0, TimeSpan.Zero);
    static B135Ledger.Ev E(int id, int hours, string kind, decimal? kg, string? lot = null, string? dest = null, string status = "Active", decimal? level = null) =>
        new(id, T0.AddHours(hours), kind, kg, level, lot, null, dest, null, status);

    [Fact]
    public void Withdrawals_split_proportionally_across_every_lot_in_the_tank()
    {
        // fixture numbers only (not plant data): 1000 of lot A and 3000 of lot B, then 2000 leaves
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 1000, "A"), E(2, 1, "Receipt", 3000, "B"), E(3, 2, "Withdrawal", 2000, dest: "DS-04") });
        Assert.Empty(r.Errors);
        var w = r.Steps.Single(s => s.Kind == "Withdrawal");
        Assert.Equal(500m, w.From.Single(a => a.Lot == "A").Kg);
        Assert.Equal(1500m, w.From.Single(a => a.Lot == "B").Kg);
        Assert.Equal(2000m, r.Balance);
        Assert.Equal(500m, r.Contents.Single(a => a.Lot == "A").Kg);
    }

    [Fact]
    public void Allocation_is_time_ordered_not_insertion_ordered()
    {
        // lot B arrives before the withdrawal even though it was entered last
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 1000, "A"), E(3, 5, "Withdrawal", 1000, dest: "X"), E(2, 3, "Receipt", 1000, "B") });
        Assert.Empty(r.Errors);
        Assert.Equal(500m, r.Steps.Single(s => s.Kind == "Withdrawal").From.Single(a => a.Lot == "B").Kg);
    }

    [Fact]
    public void A_withdrawal_larger_than_the_tank_is_an_error_and_does_not_move_the_balance()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 100, "A"), E(2, 1, "Withdrawal", 101, dest: "X") });
        Assert.Single(r.Errors);
        Assert.Equal(100m, r.Balance);
    }

    [Fact]
    public void Unverified_and_reference_rows_never_move_the_book()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 100, "A"), E(2, 1, "Receipt", 5000, "scan", status: "Unverified"), E(3, 2, "Reference", 1912, dest: "DS-04") });
        Assert.Equal(100m, r.Balance);
        Assert.Empty(r.Errors);
    }

    [Fact]
    public void An_unknown_split_lot_is_never_divided()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Receipt", 1300, "134+135"), E(2, 1, "Withdrawal", 650, dest: "DS-05") });
        var from = r.Steps.Last().From;
        Assert.Single(from);
        Assert.Equal("134+135", from[0].Lot);
    }

    [Fact]
    public void Levels_use_the_calibration_and_are_compared_with_the_book_without_changing_it()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 2000, "A"), E(2, 1, "Level", null, level: 70) }, kgPerCm: 27m);
        var l = Assert.Single(r.Levels);
        Assert.Equal(1890m, l.CalibratedKg);
        Assert.Equal(-110m, l.DifferenceKg);
        Assert.Equal(2000m, r.Balance);
    }

    [Fact]
    public void Without_a_calibration_no_mass_is_derived_from_a_level()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Level", null, level: 70) });
        Assert.Null(r.Levels.Single().CalibratedKg);
    }

    [Fact]
    public void Table_calibration_interpolates_and_refuses_outside_the_range()
    {
        var table = new List<(decimal, decimal)> { (0, 0), (100, 3000), (200, 5000) };
        Assert.Equal(1500m, B135Ledger.Calibrate(50, null, table));
        Assert.Equal(4000m, B135Ledger.Calibrate(150, null, table));
        Assert.Null(B135Ledger.Calibrate(250, null, table));
    }

    [Fact]
    public void Reverse_and_forward_traceability()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 1000, "A"), E(2, 1, "Receipt", 1000, "B"), E(3, 2, "Withdrawal", 1000, dest: "DS-04"), E(4, 3, "Withdrawal", 500, dest: "DS-05") });
        var back = B135Ledger.TraceOf(r, "DS-04");
        Assert.Equal(1000m, back.Sources.Sum(s => s.Kg));
        var fwd = B135Ledger.TraceOf(r, "A");
        Assert.Equal(2, fwd.Downstream.Count);
        Assert.Equal(1000m, r.Steps.Where(s => s.Kind == "Withdrawal").Sum(s => s.Kg) - 500m);
    }

    [Fact]
    public void Rounding_never_creates_or_destroys_mass()
    {
        var r = B135Ledger.Replay(new[] { E(1, 0, "Opening", 100, "A"), E(2, 1, "Receipt", 100, "B"), E(3, 2, "Receipt", 100, "C"), E(4, 3, "Withdrawal", 100, dest: "X") });
        Assert.Equal(100m, r.Steps.Last().From.Sum(a => a.Kg));
        Assert.Equal(200m, r.Balance);
    }
}
