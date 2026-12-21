using Dapper;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.SapWrites;

public record PartnerContact(int Code, string Name, string? Phone, string? Email);
public record PartnerAddress(string Name, string Type, string? Street, string? Block, string? City, string? State, string? ZipCode, string? Country, string? Gstin);
public record PartnerProfile(string CardCode, string CardName, string? Phone, string? Email, string? Gstin, int? PaymentGroupCode, int? SalesPersonCode, string? Currency, int? ShippingType, int? PriceList,
    string? DefaultBillTo, string? DefaultShipTo, List<PartnerContact> Contacts, List<PartnerAddress> Addresses);

/// <summary>READ-ONLY: what a document form needs about one business partner. Never writes.</summary>
public interface IPartnerProfileReader { Task<PartnerProfile?> GetAsync(string cardCode, CancellationToken ct = default); }

public sealed class SqlPartnerProfileReader : IPartnerProfileReader
{
    private readonly ICompanyConnectionFactory _db;
    public SqlPartnerProfileReader(ICompanyConnectionFactory db) => _db = db;

    public async Task<PartnerProfile?> GetAsync(string cardCode, CancellationToken ct = default)
    {
        using var c = _db.CreateUnscopedConnection();
        var b = await c.QueryFirstOrDefaultAsync(new CommandDefinition(
            @"SELECT CardCode,CardName,Phone1,E_Mail,LicTradNum TaxIdNum,GroupNum,SlpCode,Currency,ShipType,ListNum,BillToDef,ShipToDef FROM OCRD WHERE CardCode=@cardCode", new { cardCode }, cancellationToken: ct));
        if (b is null) return null;
        var contacts = (await c.QueryAsync(new CommandDefinition(
            "SELECT CntctCode,Name,Tel1,E_MailL FROM OCPR WHERE CardCode=@cardCode AND ISNULL(Active,'Y')<>'N' ORDER BY Name", new { cardCode }, cancellationToken: ct)))
            .Select(x => new PartnerContact((int)x.CntctCode, (string)(x.Name ?? ""), (string?)x.Tel1, (string?)x.E_MailL)).ToList();
        var addresses = (await c.QueryAsync(new CommandDefinition(
            "SELECT Address,AdresType,Street,Block,City,State,ZipCode,Country,GSTRegnNo FROM CRD1 WHERE CardCode=@cardCode ORDER BY AdresType DESC,LineNum", new { cardCode }, cancellationToken: ct)))
            .Select(x => new PartnerAddress((string)(x.Address ?? ""), (string)x.AdresType == "S" ? "ShipTo" : "BillTo", (string?)x.Street, (string?)x.Block, (string?)x.City, (string?)x.State, (string?)x.ZipCode, (string?)x.Country, (string?)x.GSTRegnNo)).ToList();
        return new PartnerProfile((string)b.CardCode, (string)(b.CardName ?? ""), (string?)b.Phone1, (string?)b.E_Mail, (string?)b.TaxIdNum, (int?)b.GroupNum, (int?)b.SlpCode, (string?)b.Currency, (int?)b.ShipType, (int?)b.ListNum,
            (string?)b.BillToDef, (string?)b.ShipToDef, contacts, addresses);
    }
}
