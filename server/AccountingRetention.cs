namespace Decont;

/// <summary>Advisory minimum for the default calendar-year accounting policy.
/// Legal holds and longer previously recorded deadlines must never be shortened.
/// Actual fiscal-year end and special retention obligations must be verified by the customer.</summary>
public static class AccountingRetention
{
    // Article 25 of Romanian Accounting Law 82/1991: five years from 1 July
    // of the year following the end of the relevant financial year.
    public static DateTime Minimum(DateTime financialYearEnd)
        => new(financialYearEnd.Year + 6, 7, 1, 0, 0, 0, DateTimeKind.Utc);

    public static DateTime PreserveMinimum(DateTime? existing, DateTime financialYearEnd)
    {
        var minimum = Minimum(financialYearEnd);
        return existing is DateTime prior && prior > minimum ? prior : minimum;
    }
}
