/* 058 Service mobile app: registered devices for push, per-item inbox read state, and a push cursor with a delivery log.
   Idempotent. Adds tables only; no existing table or row is changed. */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.SvcDevices','U') IS NULL
CREATE TABLE dbo.SvcDevices(
  Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_SvcDevices PRIMARY KEY,
  Company nvarchar(20) NOT NULL,
  Principal nvarchar(100) NOT NULL,            -- a portal username, or 'customer:<id>'
  Kind varchar(10) NOT NULL CONSTRAINT CK_SvcDevices_Kind CHECK (Kind IN ('Staff','Customer')),
  Platform varchar(10) NOT NULL CONSTRAINT CK_SvcDevices_Platform CHECK (Platform IN ('android','ios','web')),
  TokenHash char(64) NOT NULL,                 -- SHA-256 of the push token, used to find and de-duplicate it
  ProtectedToken nvarchar(800) NOT NULL,       -- the push token itself, protected with the server's data protection keys
  Registered datetime2 NOT NULL CONSTRAINT DF_SvcDevices_Registered DEFAULT SYSUTCDATETIME(),
  LastSeen datetime2 NOT NULL CONSTRAINT DF_SvcDevices_LastSeen DEFAULT SYSUTCDATETIME(),
  Revoked bit NOT NULL CONSTRAINT DF_SvcDevices_Revoked DEFAULT 0,
  RevokedAt datetime2 NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcDevices_Token' AND object_id=OBJECT_ID('dbo.SvcDevices'))
  CREATE UNIQUE INDEX UX_SvcDevices_Token ON dbo.SvcDevices(Company,TokenHash);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcDevices_Principal' AND object_id=OBJECT_ID('dbo.SvcDevices'))
  CREATE INDEX IX_SvcDevices_Principal ON dbo.SvcDevices(Company,Principal) WHERE Revoked=0;

IF OBJECT_ID('dbo.SvcInboxRead','U') IS NULL
CREATE TABLE dbo.SvcInboxRead(
  Company nvarchar(20) NOT NULL, Principal nvarchar(100) NOT NULL, HistoryId bigint NOT NULL,
  ReadAt datetime2 NOT NULL CONSTRAINT DF_SvcInboxRead_ReadAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_SvcInboxRead PRIMARY KEY (Company,Principal,HistoryId));

IF OBJECT_ID('dbo.SvcPushCursor','U') IS NULL
CREATE TABLE dbo.SvcPushCursor(Company nvarchar(20) NOT NULL CONSTRAINT PK_SvcPushCursor PRIMARY KEY, LastHistoryId bigint NOT NULL, UpdatedAt datetime2 NOT NULL CONSTRAINT DF_SvcPushCursor_At DEFAULT SYSUTCDATETIME());

IF OBJECT_ID('dbo.SvcPushLog','U') IS NULL
CREATE TABLE dbo.SvcPushLog(
  HistoryId bigint NOT NULL, DeviceId int NOT NULL, Status varchar(20) NOT NULL, At datetime2 NOT NULL CONSTRAINT DF_SvcPushLog_At DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_SvcPushLog PRIMARY KEY (HistoryId,DeviceId));
