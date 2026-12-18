-- 053 Item-level inspection record: one row per equipment line of a call. Before/after photographs live in SvcAttachments (EquipmentId). Idempotent.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcAttachments','U') IS NULL OR COL_LENGTH('dbo.SvcVisits','OwnerUser') IS NULL THROW 50053,'053 needs migrations 046 to 050 first.',1;
IF OBJECT_ID('dbo.SvcInspections','U') IS NULL
CREATE TABLE dbo.SvcInspections(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, AssetId int NOT NULL,
  Observed nvarchar(1000) NULL, RootCause nvarchar(500) NULL, WorkPerformed nvarchar(1000) NULL,
  Checklist nvarchar(max) NULL,                                   -- JSON: [{"item":"…","result":"Pass|Fail|NA","note":"…"}]
  Result varchar(12) NOT NULL DEFAULT 'Pending',                  -- Pending, Serviced, Follow-up
  RecordedBy nvarchar(128) NULL, RecordedAt datetime2 NULL, Version int NOT NULL DEFAULT 1,
  CONSTRAINT UQ_SvcInspections UNIQUE(Company,VisitId,AssetId), CONSTRAINT CK_SvcInspections_Result CHECK(Result IN ('Pending','Serviced','Follow-up')));
COMMIT;
