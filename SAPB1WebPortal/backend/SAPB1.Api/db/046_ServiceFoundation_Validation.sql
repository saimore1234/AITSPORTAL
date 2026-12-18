-- Validation for 046. READ ONLY: it changes nothing. Run after 046 (or after its rollback, where every check should FAIL on purpose).
-- Result: one row per check. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
DECLARE @t sysname, @c sysname;

DECLARE @cols TABLE(Tbl sysname, Col sysname);
INSERT @cols VALUES
 ('SvcCustomers','CreatedBy'),('SvcCustomers','CreatedAt'),('SvcCustomers','BranchCode'),('SvcCustomers','CustomerCode'),
 ('SvcCustomers','SapCardCode'),('SvcCustomers','WhatsAppConsent'),('SvcCustomers','PortalAccess'),('SvcCustomers','Mobile'),
 ('SvcSites','CreatedBy'),('SvcSites','Active'),('SvcSites','Version'),('SvcSites','District'),('SvcSites','Latitude'),
 ('SvcAssets','UpdatedBy'),('SvcAssets','Active'),('SvcAssets','Version'),
 ('SvcVisits','CreatedBy'),('SvcVisits','CreatedAt'),('SvcVisits','Active'),('SvcVisits','BranchCode');
INSERT @r SELECT 'column '+Tbl+'.'+Col, IIF(COL_LENGTH('dbo.'+Tbl,Col) IS NULL,0,1), NULL FROM @cols;

INSERT @r SELECT 'table SvcAudit', IIF(OBJECT_ID('dbo.SvcAudit','U') IS NULL,0,1), NULL;
INSERT @r SELECT 'index '+n, IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name=n),1,0), NULL
  FROM (VALUES('UX_SvcCustomers_Code'),('IX_SvcCustomers_Sap'),('IX_SvcSites_Area'),('IX_SvcAssets_Customer'),('IX_SvcVisits_Technician'),('IX_SvcHistory_Visit')) v(n);

-- data checks only run when the columns exist
IF COL_LENGTH('dbo.SvcCustomers','CreatedBy') IS NOT NULL
BEGIN
  INSERT @r SELECT 'customers without CreatedBy', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcCustomers WHERE CreatedBy IS NULL;
  INSERT @r SELECT 'customer codes unique per company', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' duplicates')
    FROM (SELECT Company,CustomerCode FROM dbo.SvcCustomers WHERE CustomerCode IS NOT NULL GROUP BY Company,CustomerCode HAVING COUNT(*)>1) d;
  INSERT @r SELECT 'no customer has consent without a recorded date', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows')
    FROM dbo.SvcCustomers WHERE WhatsAppConsent=1 AND WhatsAppConsentAt IS NULL;
END
IF COL_LENGTH('dbo.SvcVisits','CreatedBy') IS NOT NULL
  INSERT @r SELECT 'visits without CreatedBy', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' rows') FROM dbo.SvcVisits WHERE CreatedBy IS NULL;
IF COL_LENGTH('dbo.SvcSites','Active') IS NOT NULL
  INSERT @r SELECT 'every site belongs to an existing customer', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' orphans')
    FROM dbo.SvcSites s WHERE NOT EXISTS(SELECT 1 FROM dbo.SvcCustomers c WHERE c.Company=s.Company AND c.Id=s.CustomerId);
IF OBJECT_ID('dbo.Permissions','U') IS NOT NULL
  INSERT @r SELECT 'permission '+k, IIF(EXISTS(SELECT 1 FROM dbo.Permissions WHERE PermissionKey=k),1,0), NULL
    FROM (VALUES('Service.Masters'),('Service.Approve'),('Service.Report')) v(k);

SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
