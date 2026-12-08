-- Contribute workflow (USER vs BUSINESS), PostGIS metadata, moderation status, and uploaded files.
ALTER TABLE catalog.places
  ALTER COLUMN status TYPE varchar(32),
  DROP CONSTRAINT IF EXISTS places_status_check,
  ADD CONSTRAINT places_status_check CHECK (status IN ('DRAFT','PENDING_APPROVAL','PUBLISHED','REJECTED','HIDDEN','ARCHIVED')),
  ADD COLUMN author_type varchar(16) NOT NULL DEFAULT 'USER' CHECK (author_type IN ('USER','BUSINESS','ADMIN','SYSTEM')),
  ADD COLUMN google_maps_url text,
  ADD COLUMN branch_license_url text,
  ADD COLUMN business_category varchar(160),
  ADD COLUMN services jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN image_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN rejection_reason text,
  ADD COLUMN moderated_by uuid,
  ADD COLUMN moderated_at timestamptz;

CREATE INDEX places_author_status_idx ON catalog.places(author_type, status, created_at DESC, place_id);
CREATE INDEX places_created_by_idx ON catalog.places(created_by, created_at DESC, place_id);

CREATE TABLE catalog.contribute_files (
  file_id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL,
  file_kind varchar(16) NOT NULL CHECK (file_kind IN ('IMAGE','LICENSE')),
  original_filename varchar(255) NOT NULL,
  mime_type varchar(100) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  sha256 varchar(64) NOT NULL,
  file_bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX contribute_files_owner_idx ON catalog.contribute_files(owner_user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.contribute_files TO catalog_runtime;
