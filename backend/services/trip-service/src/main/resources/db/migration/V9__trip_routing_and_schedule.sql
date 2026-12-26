-- Phase 3: routing provider settings, motorbike mode, day start time, item schedule metadata, and atomic daily quota.
ALTER TABLE trip.trips
  ADD COLUMN default_transport_mode varchar(20) NOT NULL DEFAULT 'DRIVE'
  CHECK (default_transport_mode IN ('DRIVE','MOTORBIKE','BICYCLE','WALK','SELF_MANAGED'));

ALTER TABLE trip.trips
  ALTER COLUMN default_transport_mode SET DEFAULT 'MOTORBIKE';

ALTER TABLE trip.day_travel_legs
  DROP CONSTRAINT day_travel_legs_transport_mode_check;
ALTER TABLE trip.day_travel_legs
  ADD CONSTRAINT day_travel_legs_transport_mode_check
  CHECK (transport_mode IN ('DRIVE','MOTORBIKE','BICYCLE','WALK','SELF_MANAGED'));

ALTER TABLE trip.transfer_items
  DROP CONSTRAINT transfer_items_transport_mode_check;
ALTER TABLE trip.transfer_items
  ADD CONSTRAINT transfer_items_transport_mode_check
  CHECK (transport_mode IN ('WALK','DRIVE','MOTORBIKE','BICYCLE','TRANSIT','FLIGHT','OTHER'));

ALTER TABLE trip.trip_days
  ADD COLUMN start_time time NOT NULL DEFAULT '08:00';

ALTER TABLE trip.itinerary_items
  ADD COLUMN planned_start time;

ALTER TABLE trip.itinerary_items
  ADD COLUMN activity_type varchar(16) NOT NULL DEFAULT 'VISIT'
  CHECK (activity_type IN ('VISIT','BREAKFAST','LUNCH','DINNER','CAFE','STAY'));

CREATE TABLE trip.routing_daily_quota (
  quota_date date NOT NULL,
  scope varchar(32) NOT NULL,
  actor_key varchar(64) NOT NULL,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quota_date, scope, actor_key)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON trip.routing_daily_quota TO trip_runtime;
