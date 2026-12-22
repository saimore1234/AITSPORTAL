-- 062 Project Management: projects, members, boards, task groups, tasks (+assignees, dependencies, checklists), milestones, resources,
-- timesheets and budget entries. Comments, files, approvals, notifications and the activity log are the shared Wf* tables of 061.
-- PORTAL database only. Idempotent. Projects, tasks and timesheets are never deleted physically: they are archived (Active=0 / ArchivedAt).
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- needs 061 (Wf* tables) applied first

IF OBJECT_ID('dbo.PrjProjects','U') IS NULL
CREATE TABLE dbo.PrjProjects(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectNo varchar(30) NOT NULL, Code nvarchar(30) NOT NULL, Name nvarchar(200) NOT NULL,
 Description nvarchar(2000) NULL, ProjectType nvarchar(60) NULL, Category nvarchar(60) NULL,
 CustomerCode nvarchar(50) NULL, CustomerName nvarchar(200) NULL, ContactPerson nvarchar(120) NULL,
 ManagerUser nvarchar(128) NULL, OwnerUser nvarchar(128) NULL, Department nvarchar(80) NULL, Branch nvarchar(80) NULL,
 Priority varchar(10) NOT NULL CONSTRAINT DF_PrjProjects_P DEFAULT 'Normal' CONSTRAINT CK_PrjProjects_P CHECK(Priority IN('Low','Normal','High','Urgent','Critical')),
 Status varchar(12) NOT NULL CONSTRAINT DF_PrjProjects_S DEFAULT 'Draft'
   CONSTRAINT CK_PrjProjects_S CHECK(Status IN('Draft','Planning','Not Started','In Progress','On Hold','At Risk','Completed','Cancelled','Closed')),
 StartDate date NULL, PlannedEnd date NULL, ActualStart date NULL, ActualEnd date NULL,
 EstimatedBudget decimal(19,2) NOT NULL CONSTRAINT DF_PrjProjects_EB DEFAULT 0, ApprovedBudget decimal(19,2) NOT NULL CONSTRAINT DF_PrjProjects_AB DEFAULT 0,
 Currency char(3) NOT NULL CONSTRAINT DF_PrjProjects_Cur DEFAULT 'INR', BillingType varchar(20) NULL, ProjectValue decimal(19,2) NOT NULL CONSTRAINT DF_PrjProjects_PV DEFAULT 0,
 ExpectedRevenue decimal(19,2) NOT NULL CONSTRAINT DF_PrjProjects_ER DEFAULT 0, Tags nvarchar(300) NULL, CoverColor varchar(9) NULL, Notes nvarchar(2000) NULL,
 CrmAccountId int NULL, CrmOpportunityId int NULL,
 ArchivedAt datetime2 NULL, ClosedAt datetime2 NULL, Version int NOT NULL CONSTRAINT DF_PrjProjects_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjProjects_C DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_PrjProjects_No UNIQUE(Company,ProjectNo), CONSTRAINT UQ_PrjProjects_Code UNIQUE(Company,Code),
 CONSTRAINT CK_PrjProjects_Dates CHECK(PlannedEnd IS NULL OR StartDate IS NULL OR PlannedEnd>=StartDate));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjProjects_List') CREATE INDEX IX_PrjProjects_List ON dbo.PrjProjects(Company,Status,ArchivedAt);

IF OBJECT_ID('dbo.PrjMembers','U') IS NULL
CREATE TABLE dbo.PrjMembers(
 ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), Username nvarchar(128) NOT NULL,
 Role varchar(12) NOT NULL CONSTRAINT DF_PrjMembers_R DEFAULT 'Member' CONSTRAINT CK_PrjMembers_R CHECK(Role IN('Manager','Member','Reviewer','Viewer')),
 CostRate decimal(12,2) NOT NULL CONSTRAINT DF_PrjMembers_CR DEFAULT 0, AddedBy nvarchar(128) NOT NULL, AddedAt datetime2 NOT NULL CONSTRAINT DF_PrjMembers_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_PrjMembers PRIMARY KEY(ProjectId,Username));

IF OBJECT_ID('dbo.PrjBoards','U') IS NULL
CREATE TABLE dbo.PrjBoards(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), Name nvarchar(120) NOT NULL, Description nvarchar(400) NULL,
 DefaultView varchar(12) NOT NULL CONSTRAINT DF_PrjBoards_V DEFAULT 'Table', Columns nvarchar(1000) NULL, IsDefault bit NOT NULL CONSTRAINT DF_PrjBoards_D DEFAULT 0,
 Active bit NOT NULL CONSTRAINT DF_PrjBoards_A DEFAULT 1, CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjBoards_C DEFAULT SYSUTCDATETIME(),
 CONSTRAINT UQ_PrjBoards UNIQUE(ProjectId,Name));

-- configurable task groups (the Kanban lanes). LinkedStatus keeps the task status in step when a card is dragged to a lane.
IF OBJECT_ID('dbo.PrjGroups','U') IS NULL
CREATE TABLE dbo.PrjGroups(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), Name nvarchar(60) NOT NULL, Color varchar(9) NOT NULL,
 LinkedStatus varchar(16) NULL, SortOrder int NOT NULL, Active bit NOT NULL CONSTRAINT DF_PrjGroups_A DEFAULT 1, CONSTRAINT UQ_PrjGroups UNIQUE(ProjectId,Name));

-- statuses may be extended per company by an administrator; the eight standard ones are fixed in code
IF OBJECT_ID('dbo.PrjStatuses','U') IS NULL
CREATE TABLE dbo.PrjStatuses(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Name varchar(16) NOT NULL, Color varchar(9) NOT NULL, Kind varchar(10) NOT NULL
   CONSTRAINT CK_PrjStatuses_K CHECK(Kind IN('Open','Active','Review','Blocked','Hold','Done','Cancelled')), SortOrder int NOT NULL,
 Active bit NOT NULL CONSTRAINT DF_PrjStatuses_A DEFAULT 1, CONSTRAINT UQ_PrjStatuses UNIQUE(Company,Name));

IF OBJECT_ID('dbo.PrjMilestones','U') IS NULL
CREATE TABLE dbo.PrjMilestones(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), MilestoneNo varchar(30) NOT NULL, Name nvarchar(150) NOT NULL,
 Description nvarchar(1000) NULL, PlannedDate date NOT NULL, ActualDate date NULL, OwnerUser nvarchar(128) NULL,
 Status varchar(12) NOT NULL CONSTRAINT DF_PrjMilestones_S DEFAULT 'Pending' CONSTRAINT CK_PrjMilestones_S CHECK(Status IN('Pending','In Progress','Achieved','Missed','Cancelled')),
 IsCritical bit NOT NULL CONSTRAINT DF_PrjMilestones_Cr DEFAULT 0, Remarks nvarchar(500) NULL, Active bit NOT NULL CONSTRAINT DF_PrjMilestones_A DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjMilestones_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_PrjMilestones UNIQUE(Company,MilestoneNo));

IF OBJECT_ID('dbo.PrjTasks','U') IS NULL
CREATE TABLE dbo.PrjTasks(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), BoardId int NULL REFERENCES dbo.PrjBoards(Id),
 TaskNo varchar(30) NOT NULL, Title nvarchar(250) NOT NULL, Description nvarchar(4000) NULL, ParentId int NULL REFERENCES dbo.PrjTasks(Id), TaskType nvarchar(40) NULL,
 AssigneeUser nvarchar(128) NULL, ReviewerUser nvarchar(128) NULL,
 Priority varchar(10) NOT NULL CONSTRAINT DF_PrjTasks_P DEFAULT 'Normal' CONSTRAINT CK_PrjTasks_P CHECK(Priority IN('Low','Normal','High','Urgent','Critical')),
 Status varchar(16) NOT NULL CONSTRAINT DF_PrjTasks_S DEFAULT 'To Do', GroupId int NULL REFERENCES dbo.PrjGroups(Id), MilestoneId int NULL REFERENCES dbo.PrjMilestones(Id),
 StartDate date NULL, DueDate date NULL, CompletedAt datetime2 NULL, EstimatedHours decimal(9,2) NOT NULL CONSTRAINT DF_PrjTasks_EH DEFAULT 0,
 Progress tinyint NOT NULL CONSTRAINT DF_PrjTasks_Pr DEFAULT 0 CONSTRAINT CK_PrjTasks_Pr CHECK(Progress BETWEEN 0 AND 100),
 Labels nvarchar(200) NULL, ReminderAt datetime2 NULL, SortOrder int NOT NULL CONSTRAINT DF_PrjTasks_O DEFAULT 0, RollupFromChildren bit NOT NULL CONSTRAINT DF_PrjTasks_RC DEFAULT 1,
 Active bit NOT NULL CONSTRAINT DF_PrjTasks_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_PrjTasks_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjTasks_C DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_PrjTasks_No UNIQUE(Company,TaskNo), CONSTRAINT CK_PrjTasks_Dates CHECK(DueDate IS NULL OR StartDate IS NULL OR DueDate>=StartDate),
 CONSTRAINT CK_PrjTasks_NotSelf CHECK(ParentId IS NULL OR ParentId<>Id));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjTasks_Project') CREATE INDEX IX_PrjTasks_Project ON dbo.PrjTasks(Company,ProjectId,Active,Status);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjTasks_Assignee') CREATE INDEX IX_PrjTasks_Assignee ON dbo.PrjTasks(Company,AssigneeUser,Active,DueDate);

IF OBJECT_ID('dbo.PrjTaskAssignees','U') IS NULL
CREATE TABLE dbo.PrjTaskAssignees(TaskId int NOT NULL REFERENCES dbo.PrjTasks(Id), Username nvarchar(128) NOT NULL, AddedBy nvarchar(128) NOT NULL,
 AddedAt datetime2 NOT NULL CONSTRAINT DF_PrjTaskAssignees_At DEFAULT SYSUTCDATETIME(), CONSTRAINT PK_PrjTaskAssignees PRIMARY KEY(TaskId,Username));

IF OBJECT_ID('dbo.PrjTaskDependencies','U') IS NULL
CREATE TABLE dbo.PrjTaskDependencies(TaskId int NOT NULL REFERENCES dbo.PrjTasks(Id), DependsOnId int NOT NULL REFERENCES dbo.PrjTasks(Id),
 LagDays int NOT NULL CONSTRAINT DF_PrjTaskDep_L DEFAULT 0, CONSTRAINT PK_PrjTaskDependencies PRIMARY KEY(TaskId,DependsOnId), CONSTRAINT CK_PrjTaskDep_Self CHECK(TaskId<>DependsOnId));

IF OBJECT_ID('dbo.PrjChecklists','U') IS NULL
CREATE TABLE dbo.PrjChecklists(Id int IDENTITY PRIMARY KEY, TaskId int NOT NULL REFERENCES dbo.PrjTasks(Id), Text nvarchar(300) NOT NULL, Done bit NOT NULL CONSTRAINT DF_PrjChecklists_D DEFAULT 0,
 SortOrder int NOT NULL, DoneBy nvarchar(128) NULL, DoneAt datetime2 NULL);

IF OBJECT_ID('dbo.PrjResources','U') IS NULL
CREATE TABLE dbo.PrjResources(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), Username nvarchar(128) NOT NULL, Role nvarchar(60) NULL, Department nvarchar(80) NULL,
 AllocationPct decimal(5,1) NOT NULL CONSTRAINT CK_PrjResources_Pct CHECK(AllocationPct>0 AND AllocationPct<=200), PlannedHours decimal(9,2) NOT NULL CONSTRAINT DF_PrjResources_PH DEFAULT 0,
 StartDate date NOT NULL, EndDate date NOT NULL, Active bit NOT NULL CONSTRAINT DF_PrjResources_A DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjResources_C DEFAULT SYSUTCDATETIME(), CONSTRAINT CK_PrjResources_Dates CHECK(EndDate>=StartDate));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjResources_User') CREATE INDEX IX_PrjResources_User ON dbo.PrjResources(Company,Username,Active,StartDate,EndDate);

IF OBJECT_ID('dbo.PrjTimesheets','U') IS NULL
CREATE TABLE dbo.PrjTimesheets(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, TimesheetNo varchar(30) NOT NULL, Username nvarchar(128) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id),
 TaskId int NULL REFERENCES dbo.PrjTasks(Id), WorkDate date NOT NULL, StartTime time(0) NULL, EndTime time(0) NULL, BreakMinutes int NOT NULL CONSTRAINT DF_PrjTimesheets_B DEFAULT 0,
 Hours decimal(6,2) NOT NULL CONSTRAINT CK_PrjTimesheets_H CHECK(Hours>0 AND Hours<=24), BillableHours decimal(6,2) NOT NULL CONSTRAINT DF_PrjTimesheets_BH DEFAULT 0,
 Description nvarchar(500) NULL,
 Status varchar(10) NOT NULL CONSTRAINT DF_PrjTimesheets_S DEFAULT 'Draft' CONSTRAINT CK_PrjTimesheets_S CHECK(Status IN('Draft','Submitted','Approved','Rejected')),
 SubmittedAt datetime2 NULL, ApprovedBy nvarchar(128) NULL, ApprovedAt datetime2 NULL, RejectReason nvarchar(300) NULL, Active bit NOT NULL CONSTRAINT DF_PrjTimesheets_A DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjTimesheets_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_PrjTimesheets_No UNIQUE(Company,TimesheetNo), CONSTRAINT CK_PrjTimesheets_Bill CHECK(BillableHours>=0 AND BillableHours<=Hours),
 CONSTRAINT CK_PrjTimesheets_Time CHECK(EndTime IS NULL OR StartTime IS NULL OR EndTime<>StartTime));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjTimesheets_User') CREATE INDEX IX_PrjTimesheets_User ON dbo.PrjTimesheets(Company,Username,WorkDate,Active);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjTimesheets_Project') CREATE INDEX IX_PrjTimesheets_Project ON dbo.PrjTimesheets(Company,ProjectId,Status,Active);

-- cost and revenue entries: Actual Cost = these costs + approved timesheet hours x the member's cost rate
IF OBJECT_ID('dbo.PrjBudgetEntries','U') IS NULL
CREATE TABLE dbo.PrjBudgetEntries(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.PrjProjects(Id), EntryDate date NOT NULL,
 Kind varchar(8) NOT NULL CONSTRAINT CK_PrjBudgetEntries_K CHECK(Kind IN('Cost','Revenue')), Category nvarchar(60) NOT NULL, Description nvarchar(300) NULL,
 Amount decimal(19,2) NOT NULL CONSTRAINT CK_PrjBudgetEntries_A CHECK(Amount>0), Reference nvarchar(60) NULL, Active bit NOT NULL CONSTRAINT DF_PrjBudgetEntries_A DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_PrjBudgetEntries_C DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PrjBudgetEntries_Project') CREATE INDEX IX_PrjBudgetEntries_Project ON dbo.PrjBudgetEntries(Company,ProjectId,Kind,Active);

COMMIT;
