SELECT CASE WHEN COL_LENGTH('dbo.SvcVisits','PreferredTime') IS NOT NULL THEN 1 ELSE 0 END AS PreferredTimeColumnPresent;
