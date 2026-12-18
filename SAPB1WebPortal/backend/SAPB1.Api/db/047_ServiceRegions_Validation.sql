-- Validation for 047. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table '+n, IIF(OBJECT_ID('dbo.'+n,'U') IS NULL,0,1), NULL
 FROM (VALUES('SvcRegions'),('SvcRegionAreas'),('SvcTechnicians'),('SvcTechnicianRegions'),('SvcTechnicianSkills')) v(n);
INSERT @r SELECT 'column '+t+'.RegionId', IIF(COL_LENGTH('dbo.'+t,'RegionId') IS NULL,0,1), NULL FROM (VALUES('SvcSites'),('SvcVisits')) v(t);
INSERT @r SELECT 'index UX_SvcRegionAreas_Key', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcRegionAreas_Key'),1,0), NULL;
IF OBJECT_ID('dbo.SvcRegionAreas','U') IS NOT NULL
BEGIN
  INSERT @r SELECT 'no place mapped to two active regions', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' duplicates')
    FROM (SELECT Company,AreaKey FROM dbo.SvcRegionAreas WHERE Active=1 GROUP BY Company,AreaKey HAVING COUNT(*)>1) d;
  INSERT @r SELECT 'every area belongs to a region of the same company', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcRegionAreas a JOIN dbo.SvcRegions r ON r.Id=a.RegionId WHERE r.Company<>a.Company;
  INSERT @r SELECT 'every technician region link stays in one company', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcTechnicianRegions t JOIN dbo.SvcRegions r ON r.Id=t.RegionId WHERE r.Company<>t.Company;
END
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
