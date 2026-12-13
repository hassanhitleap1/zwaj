-- Original optional questionnaire fields for SAKAN; inspired by common matrimonial profile patterns.
-- Run AFTER 008_message_limits.sql, in staging first. No data imported from third-party sites.
ALTER TABLE profiles
 ADD COLUMN height_cm SMALLINT UNSIGNED NULL,
 ADD COLUMN weight_kg SMALLINT UNSIGNED NULL,
 ADD COLUMN profession VARCHAR(100) NULL,
 ADD COLUMN nationality CHAR(2) NULL,
 ADD COLUMN education_level VARCHAR(24) NULL,
 ADD COLUMN marriage_type VARCHAR(30) NULL,
 ADD COLUMN accepts_polygamy VARCHAR(16) NULL,
 ADD COLUMN hijab_preference VARCHAR(20) NULL,
 ADD COLUMN religion VARCHAR(40) NULL,
 ADD CONSTRAINT profile_height_range CHECK (height_cm IS NULL OR height_cm BETWEEN 100 AND 230),
 ADD CONSTRAINT profile_weight_range CHECK (weight_kg IS NULL OR weight_kg BETWEEN 30 AND 300),
 ADD CONSTRAINT profile_education CHECK (education_level IS NULL OR education_level IN ('secondary','diploma','bachelor','master','doctorate','other')),
 ADD CONSTRAINT profile_marriage_type CHECK (marriage_type IS NULL OR marriage_type IN ('traditional','special_conditions','discuss')),
 ADD CONSTRAINT profile_polygamy CHECK (accepts_polygamy IS NULL OR accepts_polygamy IN ('yes','no','discuss')),
 ADD CONSTRAINT profile_hijab CHECK (hijab_preference IS NULL OR hijab_preference IN ('wears','does_not_wear','prefer_not_to_say'));
-- Sensitive optional answers are not exposed by the public discovery query.
-- Do not index, export or display these fields to other members without informed consent.
