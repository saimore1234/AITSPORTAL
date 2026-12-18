-- Validation for 048. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table SvcAttachments', IIF(OBJECT_ID('dbo.SvcAttachments','U') IS NULL,0,1), NULL;
INSERT @r SELECT 'index '+n, IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name=n),1,0), NULL
 FROM (VALUES('IX_SvcAttachments_Entity'),('IX_SvcAttachments_Ticket'),('IX_SvcAttachments_Equipment'),('IX_SvcAttachments_Hash')) v(n);
INSERT @r SELECT 'foreign key FK_SvcCustomers_Logo', IIF(EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcCustomers_Logo'),1,0), NULL;
IF OBJECT_ID('dbo.SvcAttachments','U') IS NOT NULL
BEGIN
  INSERT @r SELECT 'no stored path contains ".." or a drive or a leading slash', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcAttachments WHERE RelativePath LIKE '%..%' OR RelativePath LIKE '%:%' OR RelativePath LIKE '/%' OR RelativePath LIKE '\%';
  INSERT @r SELECT 'no storage name contains a path separator', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcAttachments WHERE StorageName LIKE '%/%' OR StorageName LIKE '%\%';
END
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
