-- Validation for 055. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table '+t, IIF(OBJECT_ID('dbo.'+t,'U') IS NULL,0,1), NULL FROM (VALUES('SvcAmcContracts'),('SvcAmcEquipment'),('SvcFeedback')) v(t);
INSERT @r SELECT 'column '+t+'.'+c, IIF(COL_LENGTH('dbo.'+t,c) IS NULL,0,1), NULL FROM (VALUES('SvcVisits','AmcId'),('SvcLines','AmcId'),('SvcAssets','LastServiceAt')) v(t,c);
IF OBJECT_ID('dbo.SvcAmcContracts','U') IS NOT NULL
BEGIN
  INSERT @r SELECT 'no overlapping live coverage of one machine', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' overlaps')
    FROM dbo.SvcAmcEquipment a JOIN dbo.SvcAmcContracts ca ON ca.Id=a.AmcId AND ca.Status IN ('PendingApproval','Approved','Active','Suspended')
    JOIN dbo.SvcAmcEquipment b ON b.Company=a.Company AND b.AssetId=a.AssetId AND b.Id>a.Id AND b.Active=1
    JOIN dbo.SvcAmcContracts cb ON cb.Id=b.AmcId AND cb.Status IN ('PendingApproval','Approved','Active','Suspended') AND cb.StartDate<=ca.EndDate AND cb.EndDate>=ca.StartDate WHERE a.Active=1;
  INSERT @r SELECT 'totals add up (amount + tax = total)', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcAmcContracts WHERE ABS(Amount+TaxAmount-Total)>0.01;
END
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
