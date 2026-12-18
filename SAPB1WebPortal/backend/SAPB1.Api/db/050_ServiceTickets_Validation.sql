-- Validation for 050. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'column SvcVisits.'+c, IIF(COL_LENGTH('dbo.SvcVisits',c) IS NULL,0,1), NULL
 FROM (VALUES('Priority'),('Category'),('Description'),('RaisedBy'),('OwnerUser'),('RoutedAt'),('PreferredDate'),('ContactPhone')) v(c);
INSERT @r SELECT 'index '+n, IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name=n),1,0), NULL FROM (VALUES('IX_SvcVisits_Owner'),('IX_SvcVisits_Queue')) v(n);
IF COL_LENGTH('dbo.SvcVisits','Priority') IS NOT NULL
BEGIN
  INSERT @r SELECT 'every call has a valid priority', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcVisits WHERE Priority NOT IN ('Critical','High','Medium','Low');
  INSERT @r SELECT 'an owned call is always routed to a region', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcVisits WHERE OwnerUser IS NOT NULL AND RegionId IS NULL;
END
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
