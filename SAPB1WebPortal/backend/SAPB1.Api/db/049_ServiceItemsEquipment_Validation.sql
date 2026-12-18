-- Validation for 049. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table '+n, IIF(OBJECT_ID('dbo.'+n,'U') IS NULL,0,1), NULL FROM (VALUES('SvcItems'),('SvcItemSpares')) v(n);
INSERT @r SELECT 'column SvcAssets.'+c, IIF(COL_LENGTH('dbo.SvcAssets',c) IS NULL,0,1), NULL
 FROM (VALUES('EquipmentCode'),('ItemId'),('InstallDate'),('WarrantyEnd'),('AmcEnd'),('Latitude'),('Status'),('QrToken'),('RegionId')) v(c);
INSERT @r SELECT 'index '+n, IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name=n),1,0), NULL
 FROM (VALUES('UX_SvcAssets_Code'),('UX_SvcAssets_Qr'),('UX_SvcItems_Sap')) v(n);
IF COL_LENGTH('dbo.SvcAssets','QrToken') IS NOT NULL
BEGIN
  INSERT @r SELECT 'every equipment row has a code and a QR token', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcAssets WHERE EquipmentCode IS NULL OR QrToken IS NULL;
  INSERT @r SELECT 'QR tokens are unique', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' duplicates') FROM (SELECT QrToken FROM dbo.SvcAssets GROUP BY QrToken HAVING COUNT(*)>1) d;
  INSERT @r SELECT 'warranty/AMC end is never before start', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcAssets WHERE WarrantyEnd<WarrantyStart OR AmcEnd<AmcStart;
  INSERT @r SELECT 'equipment never points at an item of another company', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcAssets a JOIN dbo.SvcItems i ON i.Id=a.ItemId WHERE i.Company<>a.Company;
END
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
