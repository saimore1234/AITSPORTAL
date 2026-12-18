-- Rollback of 053. DELETES every item-level inspection record. Back up first. Safe to re-run.
DROP TABLE IF EXISTS dbo.SvcInspections;
