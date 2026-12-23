-- DEMO DATA ONLY: basic production masters for both companies so the PPC pages have something to show.
-- Demo database only; safe to re-run. Does not touch SAP.
SET NOCOUNT ON; SET XACT_ABORT ON;
IF DB_NAME() NOT LIKE '%ServiceDemo%' THROW 50001, 'Demo seed refuses to run outside the demo database.', 1;
DECLARE @by nvarchar(100)=N'manager', @c nvarchar(50);
DECLARE co CURSOR LOCAL FOR SELECT v FROM (VALUES (N'AOPL'),(N'VIPRA')) x(v);
OPEN co; FETCH NEXT FROM co INTO @c;
WHILE @@FETCH_STATUS=0
BEGIN
  IF NOT EXISTS (SELECT 1 FROM dbo.PpcDepartments WHERE CompanyCode=@c)
  BEGIN
    INSERT dbo.PpcDepartments(CompanyCode,Code,Name,Description,Supervisor,Status,CreatedBy,UpdatedBy) VALUES
     (@c,'PRD',N'Production',N'Main production floor',N'manager','Active',@by,@by),
     (@c,'PKG',N'Packing',N'Packing and dispatch preparation',N'manager','Active',@by,@by),
     (@c,'QC',N'Quality Control',N'Inspection and release',N'manager','Active',@by,@by),
     (@c,'STR',N'Stores',N'Raw material and finished goods stores',N'manager','Active',@by,@by);
    DECLARE @dP int=(SELECT Id FROM dbo.PpcDepartments WHERE CompanyCode=@c AND Code='PRD'),@dK int=(SELECT Id FROM dbo.PpcDepartments WHERE CompanyCode=@c AND Code='PKG');
    INSERT dbo.PpcShifts(CompanyCode,Code,Name,StartTime,EndTime,BreakMinutes,WorkingHours,DepartmentId,Status,CreatedBy,UpdatedBy) VALUES
     (@c,'GEN',N'General shift','09:00','17:30',30,8,NULL,'Active',@by,@by),
     (@c,'MRN',N'Morning shift','06:00','14:00',30,7.5,@dP,'Active',@by,@by),
     (@c,'EVE',N'Evening shift','14:00','22:00',30,7.5,@dP,'Active',@by,@by);
    DECLARE @sG int=(SELECT Id FROM dbo.PpcShifts WHERE CompanyCode=@c AND Code='GEN');
    INSERT dbo.PpcWorkstations(CompanyCode,Code,Name,WorkstationType,DepartmentId,Location,MachineCode,MachineName,Capacity,CapacityUom,CapacityPerHour,OperatorCount,ShiftId,WorkingHours,SetupMinutes,CostRatePerHour,MaintenanceStatus,Status,CreatedBy,UpdatedBy) VALUES
     (@c,'WS-MIX',N'Mixing vessel 1',N'Mixing',@dP,N'Bay A','MX-01',N'Mixing vessel 1',1000,'L',800,2,@sG,8,20,450,'OK','Active',@by,@by),
     (@c,'WS-FIL',N'Filling line 1',N'Filling',@dP,N'Bay B','FL-01',N'Filling line 1',600,'Nos',500,3,@sG,8,30,600,'OK','Active',@by,@by),
     (@c,'WS-PKG',N'Packing table 1',N'Packing',@dK,N'Bay C','PK-01',N'Packing table 1',800,'Nos',700,4,@sG,8,10,300,'OK','Active',@by,@by),
     (@c,'WS-RCT',N'Reactor 1',N'Reaction',@dP,N'Bay A','RC-01',N'Reactor 1',2000,'L',1500,2,@sG,8,45,900,'Due','Maintenance',@by,@by);
    DECLARE @wM int=(SELECT Id FROM dbo.PpcWorkstations WHERE CompanyCode=@c AND Code='WS-MIX'),@wF int=(SELECT Id FROM dbo.PpcWorkstations WHERE CompanyCode=@c AND Code='WS-FIL'),@wK int=(SELECT Id FROM dbo.PpcWorkstations WHERE CompanyCode=@c AND Code='WS-PKG');
    INSERT dbo.PpcOperations(CompanyCode,Code,Name,Description,OperationType,DefaultWorkstationId,SetupTime,RunTime,TotalTime,TimeUnit,SequenceNo,DepartmentId,Status,CreatedBy,UpdatedBy) VALUES
     (@c,'OP-MIX',N'Mixing',N'Blend ingredients',N'Process',@wM,20,60,80,'Minutes',10,@dP,'Active',@by,@by),
     (@c,'OP-FIL',N'Filling',N'Fill into containers',N'Process',@wF,30,90,120,'Minutes',20,@dP,'Active',@by,@by),
     (@c,'OP-PKG',N'Packing',N'Label and pack',N'Packing',@wK,10,45,55,'Minutes',30,@dK,'Active',@by,@by);
    IF NOT EXISTS (SELECT 1 FROM dbo.PpcWorkingWeek WHERE CompanyCode=@c) INSERT dbo.PpcWorkingWeek(CompanyCode,WorkingDays,UpdatedBy) VALUES(@c,'1,2,3,4,5,6',@by);
    INSERT dbo.PpcCalendarExceptions(CompanyCode,Name,ExceptionType,DateFrom,DateTo,WorkstationId,Status,CreatedBy,UpdatedBy) VALUES
     (@c,N'Republic Day','Holiday','2027-01-26','2027-01-26',NULL,'Active',@by,@by),
     (@c,N'Reactor 1 preventive maintenance','Maintenance',DATEADD(day,5,CAST(SYSUTCDATETIME() AS date)),DATEADD(day,6,CAST(SYSUTCDATETIME() AS date)),(SELECT Id FROM dbo.PpcWorkstations WHERE CompanyCode=@c AND Code='WS-RCT'),'Active',@by,@by);
    PRINT CONCAT('PPC masters loaded for ',@c);
  END ELSE PRINT CONCAT('PPC masters already present for ',@c,' - skipped');
  FETCH NEXT FROM co INTO @c;
END
CLOSE co; DEALLOCATE co;
