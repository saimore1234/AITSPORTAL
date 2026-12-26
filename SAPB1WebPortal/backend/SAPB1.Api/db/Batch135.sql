SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
IF DB_NAME() <> 'SapB1Portal_ServiceDemo' THROW 50001,'Demo database only',1;
BEGIN TRAN;
IF OBJECT_ID('dbo.PpcBatch135Log') IS NULL
CREATE TABLE dbo.PpcBatch135Log(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL REFERENCES dbo.PpcWorkOrders(Id),
 JobCardId int NOT NULL REFERENCES dbo.PpcJobCards(Id), RequestId uniqueidentifier NOT NULL,
 EventTime datetimeoffset NOT NULL, RecordedAt datetime2 DEFAULT SYSUTCDATETIME(), Actor nvarchar(200) NOT NULL,
 Kind varchar(24) NOT NULL, Detail nvarchar(max) NOT NULL CHECK(ISJSON(Detail)=1), FileType varchar(40), Evidence varbinary(max),
 UNIQUE(CompanyCode,RequestId));
DECLARE @u varchar(20)='TEST-AITS-135', @t datetime2=SYSUTCDATETIME(), @bom int,@wo int;
SELECT @wo=Id FROM PpcWorkOrders WITH(UPDLOCK,HOLDLOCK) WHERE CompanyCode='AOPL' AND BomCode=@u;
IF @wo IS NULL BEGIN
INSERT PpcBoms(CompanyCode,BomCode,VersionNo,ItemCode,ItemName,Uom,Quantity,Status,Remarks,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
VALUES('AOPL',@u,1,@u,'TEST Strawberry Aldehyde #135','KG',2900,'Draft','Reference diagram only. Do not release.',@u,@t,@u,@t);
SET @bom=SCOPE_IDENTITY();
INSERT PpcBomItems(BomId,LineNumber,ItemCode,ItemName,Uom,Quantity,OperationSeq)
SELECT @bom,n,concat('TEST135-',n),label,'KG',q,op FROM (VALUES(1,'EMCA',3500,1),(2,'Acetophenone F',2500,1),(3,'Sodium Ethoxide',1860,2),(4,'Soft water',3500,3),(5,'Soda and salt water',2500,3)) m(n,label,q,op);
DECLARE @ops TABLE(n int,eq varchar(30),label varchar(70),code varchar(30));
INSERT @ops(n,eq,label) VALUES(1,'DT-02','Mixing'),(2,'GLR-03','Reaction'),(3,'GLR-08','Recovery and washing'),(4,'ST-17','Shared tank transfer'),(5,'MS-03','Moisture separator'),(6,'FFE-03','Film evaporator log'),(7,'DS-08','Distillation'),(8,'CII pot','Intermediate collection'),(9,'C-09','Continuous distillation I'),(10,'C-10','Continuous distillation II'),(11,'DS-04','Separate run review'),(12,'DS-05','Recovery run review');
UPDATE @ops SET code=concat('T135-',n);
INSERT PpcWorkstations(CompanyCode,Code,Name,MaintenanceStatus,Status,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
SELECT 'AOPL',code,'TEST '+eq,'OK','Inactive',@u,@t,@u,@t FROM @ops;
INSERT PpcOperations(CompanyCode,Code,Name,SetupTime,RunTime,TotalTime,TimeUnit,Status,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
SELECT 'AOPL',code,label,0,0,0,'Minutes','Inactive',@u,@t,@u,@t FROM @ops;
INSERT PpcBomOperations(BomId,Sequence,OperationId,OperationCode,OperationName,WorkstationId,WorkstationName,SetupMinutes,RunMinutes,Mandatory,QualityCheck)
SELECT @bom,m.n,o.Id,o.Code,m.label,w.Id,w.Name,0,0,0,1 FROM @ops m JOIN PpcOperations o ON o.CompanyCode='AOPL' AND o.Code=m.code JOIN PpcWorkstations w ON w.CompanyCode='AOPL' AND w.Code=m.code;
INSERT PpcWorkOrders(CompanyCode,ItemCode,ItemName,Warehouse,Quantity,ExecutionMode,BomCode,BomSource,BomRef,BomVersion,Status,Remarks,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
VALUES('AOPL',@u,'TEST Strawberry Aldehyde #135','TEST135',2900,'JobCard',@u,'Portal',@u,1,'Draft','Historical review only. Confirm route and masses before use.',@u,@t,@u,@t);
SET @wo=SCOPE_IDENTITY();
INSERT PpcWorkOrderOperations(WorkOrderId,Sequence,OperationId,OperationCode,OperationName,WorkstationId,WorkstationName,SetupMinutes,RunMinutes,Mandatory,QualityCheck)
SELECT @wo,Sequence,OperationId,OperationCode,OperationName,WorkstationId,WorkstationName,0,0,0,1 FROM PpcBomOperations WHERE BomId=@bom;
INSERT PpcJobCards(CompanyCode,WorkOrderId,OperationRowId,Quantity,WorkstationId,Status,CreatedBy,CreatedAt,UpdatedBy,UpdatedAt)
SELECT 'AOPL',@wo,Id,2900,WorkstationId,'Draft',@u,@t,@u,@t FROM PpcWorkOrderOperations WHERE WorkOrderId=@wo;
END;
SELECT @wo WorkOrderId,Count(*) Cards FROM PpcJobCards WHERE WorkOrderId=@wo;
COMMIT;

INSERT PpcWorkOrderMaterials(WorkOrderId,ItemCode,ItemName,Uom,Warehouse,PerUnit,RequiredQty,ScrapPercent,Rate,OperationSeq)
SELECT @wo,i.ItemCode,i.ItemName,i.Uom,'TEST135',i.Quantity/b.Quantity,i.Quantity,0,0,i.OperationSeq FROM PpcBomItems i JOIN PpcBoms b ON b.Id=i.BomId WHERE b.CompanyCode='AOPL' AND b.BomCode='TEST-AITS-135' AND b.VersionNo=1 AND NOT EXISTS(SELECT 1 FROM PpcWorkOrderMaterials WHERE WorkOrderId=@wo AND ItemCode=i.ItemCode);
