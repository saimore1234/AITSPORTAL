-- Validation for 056. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table SvcRescheduleRequests', IIF(OBJECT_ID('dbo.SvcRescheduleRequests','U') IS NULL,0,1), NULL;
INSERT @r SELECT 'column SvcVisits.'+c, IIF(COL_LENGTH('dbo.SvcVisits',c) IS NULL,0,1), NULL
  FROM (VALUES('TechResponse'),('TechRespondedAt'),('TravelStatus'),('TravelAt'),('RejectedBy'),('RejectReason'),('RejectedAt'),('CustomerConfirmedAt')) v(c);
IF OBJECT_ID('dbo.SvcRescheduleRequests','U') IS NOT NULL
  INSERT @r SELECT 'at most one open reschedule request per visit', IIF(COUNT(*)=0,1,0), CONCAT(COUNT(*),' visits')
    FROM (SELECT Company,VisitId FROM dbo.SvcRescheduleRequests WHERE Status='Requested' GROUP BY Company,VisitId HAVING COUNT(*)>1) x;
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
