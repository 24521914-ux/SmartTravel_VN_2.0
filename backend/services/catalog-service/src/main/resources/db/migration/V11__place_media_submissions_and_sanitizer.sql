-- Place photo submissions linked to places + QD-1 image sanitization tracking.
CREATE TABLE catalog.place_media_submissions (
  media_id uuid PRIMARY KEY REFERENCES catalog.media_assets(media_id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES catalog.places(place_id) ON DELETE CASCADE,
  submitted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX place_media_submissions_place_idx
  ON catalog.place_media_submissions(place_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.place_media_submissions TO catalog_runtime;

ALTER TABLE catalog.media_assets
  ADD COLUMN sanitizer_version text NULL,
  ADD COLUMN sanitized_at timestamptz NULL;

ALTER TABLE catalog.contribute_files
  ADD COLUMN sanitizer_version text NULL,
  ADD COLUMN sanitized_at timestamptz NULL;
