-- Live play is on only while the row ('live_play', 'on') is here. A new database starts with it off.
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);

-- How many live runs each visitor has made today. `visitor` is a hash of their address with the day's
-- salt, and both are deleted when the next day's first visitor plays.
CREATE TABLE visitor_salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE visitor_runs (day TEXT NOT NULL, visitor TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, visitor));
