-- How many new detector checks each visitor has used today.
ALTER TABLE visitor_runs ADD COLUMN detector_checks INTEGER NOT NULL DEFAULT 0;

-- `settings` also gets the row 'detector_full_until' once the site's detector checks are used up: the
-- time when the next one is free. The page can then ask for the status without counting the calls.
