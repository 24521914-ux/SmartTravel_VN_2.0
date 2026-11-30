-- Business KYB/KYC account metadata, 1-1 business_profiles, and KYC license documents.
ALTER TABLE identity.users
  ADD COLUMN phone_number varchar(32),
  ADD COLUMN account_type varchar(16) NOT NULL DEFAULT 'USER' CHECK (account_type IN ('USER','BUSINESS')),
  ADD COLUMN kyc_status varchar(16) NOT NULL DEFAULT 'NONE' CHECK (kyc_status IN ('NONE','PENDING','APPROVED','REJECTED'));

CREATE TABLE identity.business_profiles (
  business_profile_id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES identity.users(user_id) ON DELETE CASCADE,
  company_name varchar(240) NOT NULL,
  tax_code varchar(16) NOT NULL UNIQUE CHECK (tax_code ~ '^[0-9]{10}([0-9]{3})?$'),
  headquarters_address text NOT NULL,
  business_license_url text NOT NULL,
  bank_name varchar(160) NOT NULL,
  bank_branch varchar(160) NOT NULL,
  bank_account_number varchar(64) NOT NULL,
  bank_account_holder varchar(160) NOT NULL,
  kyc_status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (kyc_status IN ('PENDING','APPROVED','REJECTED')),
  rejection_reason text,
  reviewed_by uuid REFERENCES identity.users(user_id),
  reviewed_at timestamptz,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX business_profiles_kyc_status_idx ON identity.business_profiles(kyc_status, created_at DESC, business_profile_id);

CREATE TABLE identity.kyc_documents (
  document_id uuid PRIMARY KEY,
  user_id uuid REFERENCES identity.users(user_id) ON DELETE CASCADE,
  original_filename varchar(255) NOT NULL,
  mime_type varchar(100) NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  sha256 varchar(64) NOT NULL,
  storage_path text,
  file_bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX kyc_documents_user_idx ON identity.kyc_documents(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON identity.business_profiles, identity.kyc_documents TO identity_runtime;
