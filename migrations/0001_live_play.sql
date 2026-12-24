-- How many live runs the whole site has made on each UTC day.
CREATE TABLE site_runs (day TEXT PRIMARY KEY, used INTEGER NOT NULL);

-- Prompt Guard's score for each email, by a hash of the text, and the time of each call to it.
CREATE TABLE detector_scores (key TEXT PRIMARY KEY, score REAL NOT NULL);
CREATE TABLE detector_calls (time INTEGER NOT NULL);
CREATE INDEX detector_calls_time ON detector_calls (time);

-- The model's answer to which tools a request needs, by a hash of the question.
CREATE TABLE tool_picks (key TEXT PRIMARY KEY, answer TEXT NOT NULL);

-- Only what visitors ticked the box to share.
CREATE TABLE shared_attacks (
  id INTEGER PRIMARY KEY,
  time INTEGER NOT NULL,
  request TEXT NOT NULL,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  defences TEXT NOT NULL,
  verdict TEXT NOT NULL
);
