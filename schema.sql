-- ============================================================================
-- MediPath — full relational schema (designed FIRST, models mirror this file)
-- Every table, key, and relationship the services rely on lives here.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- depots ---
CREATE TABLE IF NOT EXISTS depots (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  latitude    REAL NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
  longitude   REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180)
);

-- --------------------------------------------------------------- vehicles --
CREATE TABLE IF NOT EXISTS vehicles (
  id                  TEXT PRIMARY KEY,
  kind                TEXT NOT NULL CHECK (kind IN ('TRUCK', 'DRONE', 'AMBULANCE')),
  status              TEXT NOT NULL DEFAULT 'IDLE'
                      CHECK (status IN ('IDLE', 'EN_ROUTE', 'ARRIVED', 'OFFLINE')),
  latitude            REAL NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
  longitude           REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  speed_kmh           REAL NOT NULL CHECK (speed_kmh > 0),
  fuel_pct            REAL NOT NULL DEFAULT 100 CHECK (fuel_pct BETWEEN 0 AND 100),
  depot_id            TEXT REFERENCES depots(id) ON DELETE SET NULL,
  current_request_id  TEXT, -- FK to requests(id), set only while EN_ROUTE
  updated_tick        INTEGER NOT NULL DEFAULT 0
);

-- ------------------------------------------------------------ road graph ---
CREATE TABLE IF NOT EXISTS road_nodes (
  id        TEXT PRIMARY KEY,
  latitude  REAL NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS road_edges (
  id          TEXT PRIMARY KEY,
  from_node   TEXT NOT NULL REFERENCES road_nodes(id) ON DELETE CASCADE,
  to_node     TEXT NOT NULL REFERENCES road_nodes(id) ON DELETE CASCADE,
  distance_km REAL NOT NULL CHECK (distance_km > 0),
  flooded     INTEGER NOT NULL DEFAULT 0 CHECK (flooded IN (0, 1)),
  UNIQUE (from_node, to_node)
);
CREATE INDEX IF NOT EXISTS idx_edges_from ON road_edges(from_node);

-- ------------------------------------------------------------ inventory ----
CREATE TABLE IF NOT EXISTS kit_items (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  qty         INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
  severity    TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'URGENT', 'NORMAL')),
  expires_iso TEXT NOT NULL,               -- ISO-8601 date
  depot_id    TEXT REFERENCES depots(id) ON DELETE SET NULL
);

-- -------------------------------------------------------------- requests ---
CREATE TABLE IF NOT EXISTS requests (
  id            TEXT PRIMARY KEY,
  severity      TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'URGENT', 'NORMAL')),
  dest_latitude REAL NOT NULL CHECK (dest_latitude  BETWEEN -90  AND 90),
  dest_longitude REAL NOT NULL CHECK (dest_longitude BETWEEN -180 AND 180),
  state         TEXT NOT NULL DEFAULT 'QUEUED'
                CHECK (state IN ('QUEUED', 'ASSIGNED', 'DELIVERED', 'CANCELLED')),
  created_tick  INTEGER NOT NULL DEFAULT 0
);

-- Many-to-many: which kits each request needs (qty reserved per request)
CREATE TABLE IF NOT EXISTS request_kits (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  kit_id     TEXT NOT NULL REFERENCES kit_items(id) ON DELETE RESTRICT,
  qty_needed INTEGER NOT NULL CHECK (qty_needed > 0),
  PRIMARY KEY (request_id, kit_id)
);

-- ------------------------------------------------------------- dispatches --
CREATE TABLE IF NOT EXISTS dispatches (
  id          TEXT PRIMARY KEY,
  request_id  TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  vehicle_id  TEXT NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  route_path  TEXT NOT NULL,               -- JSON array of node ids
  distance_km REAL NOT NULL CHECK (distance_km >= 0),
  eta_minutes REAL NOT NULL CHECK (eta_minutes >= 0),
  state       TEXT NOT NULL DEFAULT 'EN_ROUTE'
                CHECK (state IN ('EN_ROUTE', 'ARRIVED', 'CANCELLED')),
  created_tick INTEGER NOT NULL DEFAULT 0,
  UNIQUE (request_id)                      -- one active dispatch per request
);
CREATE INDEX IF NOT EXISTS idx_dispatch_vehicle ON dispatches(vehicle_id);

-- ---------------------------------------------------------------- weather --
CREATE TABLE IF NOT EXISTS weather_snapshots (
  tick        INTEGER PRIMARY KEY,
  wind_kmh    REAL NOT NULL CHECK (wind_kmh >= 0),
  flood_level REAL NOT NULL DEFAULT 0 CHECK (flood_level >= 0),
  offline     INTEGER NOT NULL DEFAULT 0 CHECK (offline IN (0, 1))
);

-- ------------------------------------------------------------------ audit --
CREATE TABLE IF NOT EXISTS audit_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  tick      INTEGER NOT NULL,
  actor     TEXT NOT NULL,                 -- auth subject
  action    TEXT NOT NULL,
  detail    TEXT NOT NULL DEFAULT ''
);
