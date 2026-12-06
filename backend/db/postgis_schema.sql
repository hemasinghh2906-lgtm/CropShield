-- CropShield PostgreSQL + PostGIS target schema (migration path from the MongoDB prototype).
-- Apply with: psql "$DATABASE_URL" -f postgis_schema.sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Identity & permissions
CREATE TABLE institutions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('insurance','bank','government')), created_at timestamptz DEFAULT now());
CREATE TABLE roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL);
CREATE TABLE permissions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, description text);
CREATE TABLE role_permissions (role_id uuid REFERENCES roles(id), permission_id uuid REFERENCES permissions(id), PRIMARY KEY (role_id, permission_id));
CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id text, name text NOT NULL, designation text,
  password_hash text NOT NULL, farmer_id text, mobile text, created_at timestamptz DEFAULT now());
CREATE TABLE user_roles (user_id uuid REFERENCES users(id), role_id uuid REFERENCES roles(id), PRIMARY KEY (user_id, role_id));
CREATE TABLE institution_user_assignments (user_id uuid REFERENCES users(id), institution_id uuid REFERENCES institutions(id),
  PRIMARY KEY (user_id, institution_id), UNIQUE (institution_id, user_id));
CREATE TABLE login_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), portal text, success boolean, ip inet, at timestamptz DEFAULT now());
CREATE TABLE audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), institution_id uuid REFERENCES institutions(id),
  action text NOT NULL, entity text, entity_id text, detail text, at timestamptz DEFAULT now());

-- Geography
CREATE TABLE districts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), state text NOT NULL, name text NOT NULL, geom geometry(MultiPolygon,4326), UNIQUE (state, name));
CREATE TABLE talukas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), district_id uuid REFERENCES districts(id), name text NOT NULL, geom geometry(MultiPolygon,4326), UNIQUE (district_id, name));
CREATE TABLE gram_panchayats (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), taluka_id uuid REFERENCES talukas(id), name text NOT NULL, lgd_code text UNIQUE);
CREATE TABLE villages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), gram_panchayat_id uuid REFERENCES gram_panchayats(id), name text NOT NULL,
  lgd_code text UNIQUE, centre geometry(Point,4326), geom geometry(MultiPolygon,4326));
CREATE INDEX villages_geom_gix ON villages USING gist (geom);

-- Farmers & land
CREATE TABLE farmers (id text PRIMARY KEY, reference_id text UNIQUE, name text NOT NULL, village_id uuid REFERENCES villages(id),
  preferred_language text CHECK (preferred_language IN ('hi','mr','en')), registered_by uuid REFERENCES institutions(id), registered_at timestamptz DEFAULT now(), is_synthetic boolean DEFAULT false);
CREATE TABLE farmer_contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farmer_id text REFERENCES farmers(id), mobile text, verified boolean DEFAULT false, UNIQUE (mobile));
CREATE TABLE farmer_consent (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farmer_id text REFERENCES farmers(id), alert_id text, response text, channel text, at timestamptz DEFAULT now());
CREATE TABLE crops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, name_hi text, name_mr text);
CREATE TABLE crop_seasons (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, starts_on date, ends_on date);
CREATE TABLE land_parcels (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farmer_id text REFERENCES farmers(id), village_id uuid REFERENCES villages(id),
  survey_no text, record_area_ha numeric(10,2), source text, UNIQUE (village_id, survey_no));
CREATE TABLE farms (id text PRIMARY KEY, farmer_id text REFERENCES farmers(id) NOT NULL, parcel_id uuid REFERENCES land_parcels(id), village_id uuid REFERENCES villages(id),
  crop_id uuid REFERENCES crops(id), season_id uuid REFERENCES crop_seasons(id), monitored boolean DEFAULT true, registered_by uuid REFERENCES institutions(id), registered_at timestamptz DEFAULT now());
CREATE TABLE farm_boundaries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id text REFERENCES farms(id), geom geometry(Polygon,4326) NOT NULL,
  area_ha numeric(10,2) GENERATED ALWAYS AS (round((ST_Area(geom::geography)/10000)::numeric, 2)) STORED, source text, is_current boolean DEFAULT true, created_at timestamptz DEFAULT now());
CREATE INDEX farm_boundaries_gix ON farm_boundaries USING gist (geom);

-- Satellite & environment
CREATE TABLE satellite_sources (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, dataset text NOT NULL, revisit_days int);
CREATE TABLE processing_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id text REFERENCES farms(id), village_id uuid REFERENCES villages(id),
  status text, requested_by uuid REFERENCES users(id), started_at timestamptz, finished_at timestamptz, error text);
CREATE TABLE satellite_observations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id text REFERENCES farms(id), source_id uuid REFERENCES satellite_sources(id),
  acquired_on date NOT NULL, processed_on date, cloud_pct numeric(5,2), usable boolean, is_synthetic boolean DEFAULT false, job_id uuid REFERENCES processing_jobs(id), UNIQUE (farm_id, source_id, acquired_on));
CREATE TABLE satellite_images (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid REFERENCES satellite_observations(id), kind text, storage_url text, footprint geometry(Polygon,4326));
CREATE TABLE satellite_metadata (observation_id uuid PRIMARY KEY REFERENCES satellite_observations(id), bands text, properties jsonb);
CREATE TABLE vegetation_indices (observation_id uuid PRIMARY KEY REFERENCES satellite_observations(id), ndvi numeric(5,3), ndwi numeric(5,3), vv_db numeric(6,2), vh_db numeric(6,2));
CREATE TABLE farm_health_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id text REFERENCES farms(id), category text, health_score int,
  env_risk_score int, confidence int, evidence jsonb, at timestamptz DEFAULT now());
CREATE TABLE weather_observations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), village_id uuid REFERENCES villages(id), observed_on date, kind text CHECK (kind IN ('observed','forecast')),
  rain_mm numeric, tmax numeric, tmin numeric, soil_moisture numeric, source text, UNIQUE (village_id, observed_on, kind, source));
CREATE TABLE rainfall_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), village_id uuid REFERENCES villages(id), season_id uuid REFERENCES crop_seasons(id),
  normal_mm numeric, actual_mm numeric, deviation_pct numeric, source text, is_synthetic boolean DEFAULT false);
CREATE TABLE environmental_alerts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), village_id uuid REFERENCES villages(id), type text, level text, basis text, detail text, at timestamptz DEFAULT now());

-- Insurance (institution-scoped)
CREATE TABLE insurance_providers (institution_id uuid PRIMARY KEY REFERENCES institutions(id), irdai_code text);
CREATE TABLE insurance_policies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), policy_no text UNIQUE NOT NULL, institution_id uuid REFERENCES institutions(id) NOT NULL,
  farmer_id text REFERENCES farmers(id), season_id uuid REFERENCES crop_seasons(id), sum_insured numeric(12,2), premium numeric(12,2), valid_from date, valid_to date, status text, conditions text);
CREATE TABLE insured_farms (policy_id uuid REFERENCES insurance_policies(id), farm_id text REFERENCES farms(id), insured_area_ha numeric(10,2), PRIMARY KEY (policy_id, farm_id));
CREATE TABLE damage_alerts (id text PRIMARY KEY, institution_id uuid REFERENCES institutions(id) NOT NULL, farm_id text REFERENCES farms(id), policy_id uuid REFERENCES insurance_policies(id),
  damage_category text, risk_level text, observation_date date, summary text, status text, consent text, created_at timestamptz DEFAULT now());
CREATE TABLE insurance_claims (id text PRIMARY KEY, institution_id uuid REFERENCES institutions(id) NOT NULL, farm_id text REFERENCES farms(id), policy_id uuid REFERENCES insurance_policies(id),
  alert_id text REFERENCES damage_alerts(id), damage_category text, amount numeric(12,2), approved_amount numeric(12,2), status text NOT NULL, rejection_reason text, submitted_on date);
CREATE TABLE claim_evidence (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id text REFERENCES insurance_claims(id), kind text, reference text);
CREATE TABLE claim_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id text REFERENCES insurance_claims(id), status text, note text, by_user uuid REFERENCES users(id), at timestamptz DEFAULT now());
CREATE TABLE payment_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id text UNIQUE REFERENCES insurance_claims(id), institution_id uuid REFERENCES institutions(id),
  amount numeric(12,2), beneficiary_ref text, transaction_ref text UNIQUE, status text, initiated_at timestamptz, completed_at timestamptz, simulated boolean DEFAULT true);

-- Banking (institution-scoped)
CREATE TABLE bank_institutions (institution_id uuid PRIMARY KEY REFERENCES institutions(id), ifsc_prefix text);
CREATE TABLE loan_applications (id text PRIMARY KEY, bank_id uuid REFERENCES institutions(id) NOT NULL, farmer_id text REFERENCES farmers(id), farm_id text REFERENCES farms(id),
  product text, requested_amount numeric(12,2), status text NOT NULL, applied_on date, rejection_reason text);
CREATE TABLE loan_decisions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loan_id text REFERENCES loan_applications(id), decision text, amount numeric(12,2), remark text, by_user uuid REFERENCES users(id), at timestamptz DEFAULT now());
CREATE TABLE active_loans (loan_id text PRIMARY KEY REFERENCES loan_applications(id), start_date date, duration_months int, interest_rate numeric(5,2), emi numeric(12,2), outstanding numeric(12,2), next_due date, status text);
CREATE TABLE loan_monitoring_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loan_id text REFERENCES loan_applications(id), farm_health_id uuid REFERENCES farm_health_history(id), at timestamptz DEFAULT now());

-- Government
CREATE TABLE land_verification_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id text REFERENCES farms(id), status text, record_reference text, verified_by uuid REFERENCES users(id), verified_at timestamptz, remarks jsonb);
CREATE TABLE regional_monitoring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), taluka_id uuid REFERENCES talukas(id), period date, avg_ndvi numeric(5,3), stressed_farms int);
CREATE TABLE village_monitoring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), village_id uuid REFERENCES villages(id), period date, avg_ndvi numeric(5,3), drought_risk text, flood_risk text, summary text);
CREATE TABLE disaster_alerts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), village_id uuid REFERENCES villages(id), type text, basis text CHECK (basis IN ('observation','historical','forecast','ai_prediction')), level text, at timestamptz DEFAULT now());

-- Monitoring schedules
CREATE TABLE monitoring_schedules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid REFERENCES institutions(id), farm_id text REFERENCES farms(id), start_date date,
  duration text, frequency_days int CHECK (frequency_days IN (5,7,14,30)), assigned_to uuid REFERENCES users(id), next_check date, last_check timestamptz, status text);

-- Notifications
CREATE TABLE notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farmer_id text REFERENCES farmers(id), institution_id uuid REFERENCES institutions(id), template text, language text,
  text_en text, text_hi text, text_mr text, voice_file text, ivr_response text, created_at timestamptz DEFAULT now());
CREATE TABLE sms_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid REFERENCES notifications(id), status text, reason text, at timestamptz DEFAULT now());
CREATE TABLE voice_call_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid REFERENCES notifications(id), language text, status text, reason text, at timestamptz DEFAULT now());
CREATE TABLE notification_delivery_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid REFERENCES notifications(id), channel text, status text, at timestamptz DEFAULT now());

-- Institution data isolation (enable per-institution row level security)
ALTER TABLE insurance_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY claims_by_institution ON insurance_claims USING (institution_id = current_setting('app.institution_id')::uuid);
ALTER TABLE loan_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY loans_by_bank ON loan_applications USING (bank_id = current_setting('app.institution_id')::uuid);
