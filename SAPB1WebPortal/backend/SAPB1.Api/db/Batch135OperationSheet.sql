SET XACT_ABORT ON;
BEGIN TRAN;
IF OBJECT_ID('dbo.PpcB135OperationSheet') IS NULL
CREATE TABLE dbo.PpcB135OperationSheet(
 CompanyCode nvarchar(50) NOT NULL,BomCode nvarchar(100) NOT NULL,BomVersion int NOT NULL,
 OperationCode nvarchar(100) NOT NULL,TemplateCode nvarchar(100) NOT NULL,
 PRIMARY KEY(CompanyCode,BomCode,BomVersion,OperationCode));
INSERT dbo.PpcB135OperationSheet(CompanyCode,BomCode,BomVersion,OperationCode,TemplateCode)
SELECT 'AOPL','TEST-AITS-135',1,v.op,v.sheet FROM (VALUES
('T135-1','BATCHSHEET-39'),
('T135-2','BATCHSHEET-39'),
('T135-3','BATCHSHEET-39'),
('T135-4','BATCHSHEET-39'),
('T135-5','BATCHSHEET-39'),
('T135-6','FFE03-HOURLY'),
('T135-7','DS-FRACTION'),
('T135-8','BATCHSHEET-39'),
('T135-9','C0910-HOURLY'),
('T135-10','C0910-HOURLY'),
('T135-11','DS-FRACTION'),
('T135-12','DS-FRACTION')) v(op,sheet)
WHERE NOT EXISTS(SELECT 1 FROM dbo.PpcB135OperationSheet WITH(UPDLOCK,HOLDLOCK)
 WHERE CompanyCode='AOPL' AND BomCode='TEST-AITS-135' AND BomVersion=1 AND OperationCode=v.op);
COMMIT;
