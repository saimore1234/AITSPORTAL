-- Validation for 053. READ ONLY.
SET NOCOUNT ON;
SELECT 'table SvcInspections' Check_, CAST(IIF(OBJECT_ID('dbo.SvcInspections','U') IS NULL,0,1) AS bit) Passed, NULL Detail
UNION ALL SELECT 'one record per equipment line', CAST(IIF(OBJECT_ID('dbo.SvcInspections','U') IS NULL OR NOT EXISTS(SELECT Company,VisitId,AssetId FROM dbo.SvcInspections GROUP BY Company,VisitId,AssetId HAVING COUNT(*)>1),1,0) AS bit), NULL;
