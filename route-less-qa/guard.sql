CREATE TABLE IF NOT EXISTS cgm_synthetic_probe_guard (
  id INTEGER PRIMARY KEY CHECK(id=1),
  marker TEXT NOT NULL CHECK(marker='CGM_SYNTHETIC_20261218'),
  phase INTEGER NOT NULL DEFAULT 0 CHECK(phase BETWEEN 0 AND 4),
  state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','running','done','failed')),
  slot INTEGER NOT NULL DEFAULT 0
);
INSERT INTO cgm_synthetic_probe_guard(id,marker) VALUES(1,'CGM_SYNTHETIC_20261218') ON CONFLICT(id) DO NOTHING;
