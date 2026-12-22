SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.SvcVisits','RequestSubject') IS NULL
 ALTER TABLE dbo.SvcVisits ADD RequestSubject nvarchar(120) NULL, ServiceAddress nvarchar(300) NULL,
 RequestLatitude decimal(9,6) NULL, RequestLongitude decimal(9,6) NULL, ClosurePhone varchar(16) NULL,
 ServiceRemarks nvarchar(500) NULL, AssignedAt datetime2 NULL;
IF COL_LENGTH('dbo.SvcTechnicians','ProfileEmail') IS NULL
 ALTER TABLE dbo.SvcTechnicians ADD ProfileEmail nvarchar(160) NULL, HomeAddress nvarchar(300) NULL,
 CountryIso char(2) NULL, ProfileImage varchar(max) NULL;
COMMIT;
