-- Run once in the console of the NEW private D1 database glucopapa-cgm.
-- Safe to run again. No deletion or destructive migration.
CREATE TABLE IF NOT EXISTS cgm_observations (
  date INTEGER NOT NULL CHECK(date >= 946684800000),
  sgv INTEGER NOT NULL CHECK(sgv BETWEEN 1 AND 1000),
  PRIMARY KEY(date, sgv)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cgm_points (
  date INTEGER PRIMARY KEY,
  sgv INTEGER NOT NULL CHECK(sgv BETWEEN 1 AND 1000),
  disputed INTEGER NOT NULL DEFAULT 0 CHECK(disputed IN (0,1)),
  archive_state INTEGER NOT NULL DEFAULT 0 CHECK(archive_state IN (0,1,2))
);
CREATE INDEX IF NOT EXISTS cgm_pending ON cgm_points(date) WHERE archive_state=0 AND disputed=0;
CREATE INDEX IF NOT EXISTS cgm_visible ON cgm_points(date DESC) WHERE disputed=0;
CREATE INDEX IF NOT EXISTS cgm_disputed ON cgm_points(date DESC) WHERE disputed=1;
CREATE TABLE IF NOT EXISTS cgm_changes (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  date INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS cgm_observation_arrived
AFTER INSERT ON cgm_observations
BEGIN
  INSERT INTO cgm_points(date,sgv) VALUES(NEW.date,NEW.sgv)
  ON CONFLICT(date) DO UPDATE SET disputed=1,archive_state=2
  WHERE cgm_points.sgv<>excluded.sgv AND cgm_points.disputed=0;
END;
CREATE TRIGGER IF NOT EXISTS cgm_point_created
AFTER INSERT ON cgm_points
BEGIN
  INSERT INTO cgm_changes(date) VALUES(NEW.date);
END;
CREATE TRIGGER IF NOT EXISTS cgm_point_disputed
AFTER UPDATE OF disputed ON cgm_points
WHEN OLD.disputed<>NEW.disputed
BEGIN
  INSERT INTO cgm_changes(date) VALUES(NEW.date);
END;
CREATE TABLE IF NOT EXISTS cgm_control (
  id INTEGER PRIMARY KEY CHECK(id=1),
  schema_version INTEGER NOT NULL CHECK(schema_version=193),
  lease_token TEXT NOT NULL DEFAULT '',
  lease_until INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  retry_delay INTEGER NOT NULL DEFAULT 0,
  budget_day TEXT NOT NULL DEFAULT '',
  budget_archive_reads INTEGER NOT NULL DEFAULT 0,
  budget_archive_writes INTEGER NOT NULL DEFAULT 0,
  budget_import_reads INTEGER NOT NULL DEFAULT 0,
  import_before INTEGER NOT NULL DEFAULT 0,
  import_complete INTEGER NOT NULL DEFAULT 0,
  conflict_before INTEGER NOT NULL DEFAULT 0,
  conflict_complete INTEGER NOT NULL DEFAULT 0,
  conflict_retry_at INTEGER NOT NULL DEFAULT 0,
  last_archive_success INTEGER NOT NULL DEFAULT 0,
  last_import_success INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT ''
);
INSERT INTO cgm_control(id,schema_version) VALUES(1,193) ON CONFLICT(id) DO NOTHING;