-- Batch 135 quality extension (demo database only): e-signatures, deviations, olfactory approval, downtime CAPA, tank kind/capacity.
IF OBJECT_ID('dbo.PpcB135Signoff') IS NULL
CREATE TABLE dbo.PpcB135Signoff(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL, JobCardId int NULL,
 Role varchar(12) NOT NULL CHECK(Role IN('Operator','Supervisor','QA')), Statement nvarchar(300) NOT NULL,
 SnapshotHash char(64) NOT NULL, SnapshotNote nvarchar(300) NULL, SignedBy nvarchar(200) NOT NULL, SignedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Status varchar(8) NOT NULL DEFAULT 'Active' CHECK(Status IN('Active','Revoked')), RevokedBy nvarchar(200) NULL, RevokedAt datetime2 NULL, RevokeReason nvarchar(300) NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_B135Signoff_Active')
CREATE UNIQUE INDEX UX_B135Signoff_Active ON dbo.PpcB135Signoff(CompanyCode,WorkOrderId,JobCardId,Role) WHERE Status='Active';

IF OBJECT_ID('dbo.PpcB135Deviation') IS NULL
CREATE TABLE dbo.PpcB135Deviation(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL, JobCardId int NULL,
 DevType varchar(12) NOT NULL CHECK(DevType IN('Temperature','Pressure','Time','Yield','Sensory','Other')),
 Severity varchar(8) NOT NULL CHECK(Severity IN('Minor','Major','Critical')), Description nvarchar(1000) NOT NULL,
 ObservedValue nvarchar(100) NULL, LimitText nvarchar(200) NULL, LimitSource nvarchar(200) NULL, LogEntryId int NULL,
 Status varchar(12) NOT NULL DEFAULT 'Open' CHECK(Status IN('Open','Approved','Rejected','Closed')),
 RaisedBy nvarchar(200) NOT NULL, RaisedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 QaDecisionBy nvarchar(200) NULL, QaDecisionAt datetime2 NULL, QaNote nvarchar(500) NULL,
 RootCause nvarchar(1000) NULL, Capa nvarchar(1000) NULL, CapaOwner nvarchar(200) NULL, ClosedBy nvarchar(200) NULL, ClosedAt datetime2 NULL, SopRevisionNeeded bit NOT NULL DEFAULT 0);

IF OBJECT_ID('dbo.PpcB135Olfactory') IS NULL
CREATE TABLE dbo.PpcB135Olfactory(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL, JobCardId int NULL,
 FractionRef nvarchar(100) NOT NULL, QcRequestId int NULL, ReferenceSample nvarchar(100) NULL, Odour nvarchar(500) NOT NULL,
 Verdict varchar(8) NOT NULL CHECK(Verdict IN('Pass','Fail','Hold')), EvaluatedBy nvarchar(200) NOT NULL, EvaluatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Status varchar(10) NOT NULL DEFAULT 'Evaluated' CHECK(Status IN('Evaluated','Approved','Rejected')), PanelBy nvarchar(200) NULL, PanelAt datetime2 NULL, PanelNote nvarchar(500) NULL,
 FrozenAt datetime2 NULL, FrozenBy nvarchar(200) NULL);

IF OBJECT_ID('dbo.PpcB135DowntimeClass') IS NULL
CREATE TABLE dbo.PpcB135DowntimeClass(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, TimeLogId int NOT NULL REFERENCES dbo.PpcJobCardTimeLogs(Id),
 Class varchar(20) NOT NULL CHECK(Class IN('Mechanical','ProcessDeviation','RmQuality','UtilityFailure','Manpower','Cleaning','Idle','Planned')),
 RootCause nvarchar(1000) NULL, Capa nvarchar(1000) NULL, CapaOwner nvarchar(200) NULL, CapaDue date NULL,
 Status varchar(10) NOT NULL DEFAULT 'Classified' CHECK(Status IN('Classified','CapaOpen','Closed')),
 ClassifiedBy nvarchar(200) NOT NULL, ClassifiedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), ClosedBy nvarchar(200) NULL, ClosedAt datetime2 NULL, EffectivenessNote nvarchar(500) NULL,
 CONSTRAINT UQ_B135DtClass UNIQUE(TimeLogId));

IF COL_LENGTH('dbo.PpcB135Tank','Kind') IS NULL ALTER TABLE dbo.PpcB135Tank ADD Kind varchar(14) NOT NULL CONSTRAINT DF_B135Tank_Kind DEFAULT 'Storage';
IF COL_LENGTH('dbo.PpcB135Tank','CapacityKg') IS NULL ALTER TABLE dbo.PpcB135Tank ADD CapacityKg decimal(18,3) NULL;
IF COL_LENGTH('dbo.PpcB135Tank','Active') IS NULL ALTER TABLE dbo.PpcB135Tank ADD Active bit NOT NULL CONSTRAINT DF_B135Tank_Active DEFAULT 1;

IF OBJECT_ID('dbo.PpcB135Handover') IS NULL
CREATE TABLE dbo.PpcB135Handover(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL, Shift varchar(8) NOT NULL CHECK(Shift IN('A','B','C','General')),
 FromUser nvarchar(200) NOT NULL, FromAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Notes nvarchar(1000) NULL,
 Snapshot nvarchar(max) NOT NULL CHECK(ISJSON(Snapshot)=1),
 ToUser nvarchar(200) NULL, AckAt datetime2 NULL, AckNote nvarchar(500) NULL);
