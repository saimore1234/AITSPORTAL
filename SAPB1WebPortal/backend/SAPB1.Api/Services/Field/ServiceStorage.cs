using System.Security.Cryptography;
using System.Text.RegularExpressions;
using SkiaSharp;

namespace SAPB1.Api.Services.Field;

/// <summary>What was saved. The browser never sees StorageName or RelativePath; it only gets the attachment id.</summary>
public sealed record StoredFile(string StorageName, string RelativePath, string ContentType, long Size, string Sha256,
    string? ThumbName, int? Width, int? Height);

public sealed class StorageRule(string message) : Exception(message);

/// <summary>
/// Protected file storage for Service photographs and documents. Files live under a configured root that must be OUTSIDE the
/// application folder (so nothing here can be served as a static file); SQL Server holds only metadata (db/048).
/// Content is identified from the bytes, never from the file name or the browser's content type. Images are decoded and
/// re-encoded (compression, EXIF/GPS and any hidden payload removed) and get a thumbnail. Only the hosting layer decides where
/// the bytes go, so another store (cloud) can replace this class without touching the controllers.
/// </summary>
public sealed class ServiceStorage
{
    public const long MaxImageBytes = 15L * 1024 * 1024, MaxDocumentBytes = 25L * 1024 * 1024;
    const int MaxEdge = 2000, ThumbEdge = 320, MaxPixels = 60_000_000;
    static readonly Regex Safe = new("^[A-Za-z0-9_-]{1,64}$", RegexOptions.Compiled);

    public string Root { get; }

    public ServiceStorage(IConfiguration config, IHostEnvironment env)
    {
        var configured = config["ServiceStorage:Root"];
        var root = string.IsNullOrWhiteSpace(configured)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AITS", "ServiceStorage")
            : configured;
        Root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        var app = Path.GetFullPath(env.ContentRootPath).TrimEnd(Path.DirectorySeparatorChar);
        if (Root.Equals(app, StringComparison.OrdinalIgnoreCase) || Root.StartsWith(app + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("ServiceStorage:Root must be outside the application folder.");
    }

    /// <summary>Company codes come from the server-side registry, but are still reduced to safe characters here.</summary>
    public static string Segment(string value)
    {
        var s = Regex.Replace(value ?? "", "[^A-Za-z0-9_-]", "_");
        if (!Safe.IsMatch(s)) throw new StorageRule("Invalid storage name.");
        return s;
    }

    string Resolve(string relative)
    {
        var full = Path.GetFullPath(Path.Combine(Root, relative.Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(Root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new StorageRule("Invalid path.");
        return full;
    }

    /// <summary>The folder for one kind of file. Built only from server-known values.</summary>
    public static string Folder(string company, string entityType, string entityId, string category)
    {
        var c = "Companies/" + Segment(company) + "/";
        var id = Segment(entityId);
        return entityType switch
        {
            "Customer" => c + "Customers/" + id,
            "Item" => c + "Items/" + id,
            "Equipment" => c + "Equipment/" + id,
            "Amc" => c + "AMCContracts/" + id,
            "Ticket" => c + "ServiceTickets/" + id + "/" + category switch
            {
                "Complaint" => "Complaints", "BeforeService" => "BeforeService", "AfterService" => "AfterService",
                "Inspection" => "Inspection", "Signature" => "Signatures", "Report" => "Reports",
                _ => throw new StorageRule("Unknown ticket file category.")
            },
            "Document" => c + "Documents",
            _ => throw new StorageRule("Unknown record type.")
        };
    }

    /// <summary>Identify the content from its first bytes. Returns null when it is not an allowed type.</summary>
    public static string? Sniff(ReadOnlySpan<byte> h)
    {
        if (h.Length >= 3 && h[0] == 0xFF && h[1] == 0xD8 && h[2] == 0xFF) return "image/jpeg";
        if (h.Length >= 8 && h[0] == 0x89 && h[1] == 0x50 && h[2] == 0x4E && h[3] == 0x47 && h[4] == 0x0D && h[5] == 0x0A && h[6] == 0x1A && h[7] == 0x0A) return "image/png";
        if (h.Length >= 12 && h[0] == 'R' && h[1] == 'I' && h[2] == 'F' && h[3] == 'F' && h[8] == 'W' && h[9] == 'E' && h[10] == 'B' && h[11] == 'P') return "image/webp";
        if (h.Length >= 5 && h[0] == '%' && h[1] == 'P' && h[2] == 'D' && h[3] == 'F' && h[4] == '-') return "application/pdf";
        return null;
    }

    public async Task<StoredFile> Save(Stream input, string folder, string category, bool allowPdf, CancellationToken ct)
    {
        var limit = allowPdf ? MaxDocumentBytes : MaxImageBytes;
        using var ms = new MemoryStream();
        var buffer = new byte[81920];
        int n;
        while ((n = await input.ReadAsync(buffer, ct)) > 0)
        {
            ms.Write(buffer, 0, n);
            if (ms.Length > limit) throw new StorageRule($"The file is larger than {limit / 1024 / 1024} MB.");
        }
        if (ms.Length == 0) throw new StorageRule("The file is empty.");
        var bytes = ms.ToArray();
        var type = Sniff(bytes) ?? throw new StorageRule("Only JPEG, PNG, WebP images" + (allowPdf ? " and PDF documents" : "") + " are accepted.");
        if (type == "application/pdf" && !allowPdf) throw new StorageRule("A photograph is expected here, not a PDF.");

        string? thumbName = null;
        int? width = null, height = null;
        byte[] stored = bytes;
        string ext = "pdf";
        var dir = Resolve(folder);
        Directory.CreateDirectory(dir);
        var id = Guid.NewGuid().ToString("N");

        if (type != "application/pdf")
        {
            using var codec = SKCodec.Create(new SKMemoryStream(bytes)) ?? throw new StorageRule("This image could not be read.");
            if ((long)codec.Info.Width * codec.Info.Height > MaxPixels) throw new StorageRule("The image is too large.");
            using var bitmap = SKBitmap.Decode(codec) ?? throw new StorageRule("This image could not be read.");
            // EXIF orientation is applied by the codec on decode where supported; the re-encode drops all metadata, GPS included
            using var scaled = Fit(bitmap, MaxEdge);
            var png = type == "image/png" && category == "Signature";
            ext = png ? "png" : "jpg";
            type = png ? "image/png" : "image/jpeg";
            stored = Encode(scaled, png);
            width = scaled.Width; height = scaled.Height;
            using var thumb = Fit(scaled, ThumbEdge);
            thumbName = id + "_t.jpg";
            await File.WriteAllBytesAsync(Path.Combine(dir, thumbName), Encode(thumb, false), ct);
        }
        var name = id + "." + ext;
        await File.WriteAllBytesAsync(Path.Combine(dir, name), stored, ct);
        return new StoredFile(name, folder, type, stored.Length, Convert.ToHexString(SHA256.HashData(stored)).ToLowerInvariant(), thumbName, width, height);
    }

    static SKBitmap Fit(SKBitmap source, int edge)
    {
        var longest = Math.Max(source.Width, source.Height);
        if (longest <= edge) return source.Copy();
        var scale = (double)edge / longest;
        var info = new SKImageInfo(Math.Max(1, (int)(source.Width * scale)), Math.Max(1, (int)(source.Height * scale)));
        return source.Resize(info, SKFilterQuality.Medium) ?? source.Copy();
    }

    static byte[] Encode(SKBitmap bitmap, bool png)
    {
        using var image = SKImage.FromBitmap(bitmap);
        using var data = png ? image.Encode(SKEncodedImageFormat.Png, 100) : image.Encode(SKEncodedImageFormat.Jpeg, 82);
        return data.ToArray();
    }

    public Stream? Open(string relativePath, string name)
    {
        if (name.Contains('/') || name.Contains('\\') || name.Contains("..")) throw new StorageRule("Invalid path.");
        var path = Resolve(relativePath + "/" + name);
        return File.Exists(path) ? new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, true) : null;
    }

    public void Delete(string relativePath, params string?[] names)
    {
        foreach (var name in names.Where(x => !string.IsNullOrEmpty(x)))
        {
            try { var p = Resolve(relativePath + "/" + name!); if (File.Exists(p)) File.Delete(p); } catch { /* an orphan is harmless; the metadata decides what exists */ }
        }
    }
}
