-- SAKAN core schema for MySQL/MariaDB (XAMPP, MariaDB 10.4+). The API is the only reader/writer.
-- All DATETIME values are UTC: the API sets the session time zone to +00:00.
CREATE TABLE auth_users (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profiles (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  display_name VARCHAR(60) NOT NULL CHECK (CHAR_LENGTH(display_name) >= 2),
  birth_date DATE NOT NULL,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('male','female')),
  country CHAR(2) NOT NULL CHECK (BINARY country REGEXP '^[A-Z]{2}$'),
  city VARCHAR(80) NOT NULL CHECK (CHAR_LENGTH(city) >= 1),
  bio VARCHAR(1000) NOT NULL DEFAULT '',
  marital_status VARCHAR(10) NOT NULL DEFAULT 'single' CHECK (marital_status IN ('single','divorced','widowed','other')),
  goals VARCHAR(500) NOT NULL DEFAULT '',
  interests LONGTEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(interests)),
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  photo_visibility VARCHAR(10) NOT NULL DEFAULT 'private' CHECK (photo_visibility IN ('private','matches')),
  verified_at DATETIME(3) NULL,
  suspended_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY profiles_discovery_idx (gender,country,birth_date),
  FOREIGN KEY (id) REFERENCES auth_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Adult-only guard (a CHECK cannot use the current date).
CREATE TRIGGER profiles_adult_insert BEFORE INSERT ON profiles FOR EACH ROW
  IF NEW.birth_date > CURDATE() - INTERVAL 18 YEAR OR NEW.birth_date < CURDATE() - INTERVAL 101 YEAR THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Members must be 18-100 years old';
  END IF;

CREATE TABLE preferences (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  min_age INT NOT NULL DEFAULT 18 CHECK (min_age BETWEEN 18 AND 100),
  max_age INT NOT NULL DEFAULT 65 CHECK (max_age BETWEEN 18 AND 100),
  countries LONGTEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(countries)),
  CONSTRAINT preferences_age_order CHECK (min_age <= max_age),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE likes (
  sender_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receiver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  priority BOOLEAN NOT NULL DEFAULT FALSE,
  note VARCHAR(280) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (sender_id,receiver_id),
  KEY likes_received_priority_idx (receiver_id,priority,created_at),
  KEY likes_quota_idx (sender_id,created_at),
  FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (receiver_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT likes_not_self CHECK (sender_id <> receiver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE blocks (
  blocker_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  blocked_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (blocker_id,blocked_id),
  KEY blocks_reverse_idx (blocked_id,blocker_id),
  FOREIGN KEY (blocker_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT blocks_not_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE conversations (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  member_a CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  member_b CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY conversations_pair (member_a,member_b),
  KEY conversations_b_idx (member_b),
  FOREIGN KEY (member_a) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (member_b) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT conversations_order CHECK (member_a < member_b)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE messages (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sender_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  client_message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content TEXT NOT NULL CHECK (CHAR_LENGTH(content) BETWEEN 1 AND 4000),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY messages_idempotency (sender_id,client_message_id),
  KEY messages_history_idx (conversation_id,created_at,id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_receipts (
  conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  read_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (conversation_id,user_id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE plans (
  id VARCHAR(20) NOT NULL PRIMARY KEY,
  name_ar VARCHAR(60) NOT NULL,
  name_en VARCHAR(60) NOT NULL,
  daily_likes INT NOT NULL CHECK (daily_likes > 0),
  reveal_likes BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_boosts INT NOT NULL DEFAULT 0 CHECK (monthly_boosts >= 0),
  monthly_coins INT NOT NULL DEFAULT 0 CHECK (monthly_coins >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE plan_prices (
  plan_id VARCHAR(20) NOT NULL,
  country CHAR(2) NOT NULL CHECK (BINARY country REGEXP '^[A-Z]{2}$'),
  currency CHAR(3) NOT NULL,
  amount_minor INT NOT NULL CHECK (amount_minor >= 0),
  minor_digits SMALLINT NOT NULL CHECK (minor_digits BETWEEN 0 AND 3),
  PRIMARY KEY (plan_id,country),
  FOREIGN KEY (plan_id) REFERENCES plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO plans (id,name_ar,name_en,daily_likes,reveal_likes,monthly_boosts,monthly_coins,active) VALUES
 ('free','مجاني','Free',10,FALSE,0,0,TRUE),
 ('premium','بريميوم','Premium',50,TRUE,1,30,TRUE),
 ('gold','ذهبي','Gold',100,TRUE,4,80,TRUE);
-- Initial experimental pricing, no automatic charge or renewal.
INSERT INTO plan_prices VALUES
 ('free','JO','JOD',0,3),('premium','JO','JOD',4990,3),('gold','JO','JOD',9990,3),
 ('free','SA','SAR',0,2),('premium','SA','SAR',2900,2),('gold','SA','SAR',5900,2),
 ('free','AE','AED',0,2),('premium','AE','AED',2900,2),('gold','AE','AED',5900,2);

-- pending_user is NULL unless pending: one pending request per member.
CREATE TABLE subscription_requests (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  plan_id VARCHAR(20) NOT NULL CHECK (plan_id <> 'free'),
  amount_minor INT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL,
  minor_digits SMALLINT NOT NULL CHECK (minor_digits BETWEEN 0 AND 3),
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  payment_reference VARCHAR(190) NULL UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  resolved_at DATETIME(3) NULL,
  pending_user CHAR(36) CHARACTER SET ascii COLLATE ascii_bin AS (IF(status='pending',user_id,NULL)) VIRTUAL,
  UNIQUE KEY subscription_single_pending_idx (pending_user),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscriptions (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  plan_id VARCHAR(20) NOT NULL CHECK (plan_id <> 'free'),
  request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ends_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  KEY subscriptions_current_idx (user_id,ends_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id),
  FOREIGN KEY (request_id) REFERENCES subscription_requests(id) ON DELETE CASCADE,
  CONSTRAINT subscriptions_period CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE boosts (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ends_at DATETIME(3) NOT NULL,
  KEY boosts_user_idx (user_id,ends_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT boosts_period CHECK (ends_at > created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE verification_requests (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_at DATETIME(3) NULL,
  reviewer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  pending_user CHAR(36) CHARACTER SET ascii COLLATE ascii_bin AS (IF(status='pending',user_id,NULL)) VIRTUAL,
  UNIQUE KEY verification_pending_idx (pending_user),
  KEY verification_user_idx (user_id,created_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_id) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reports (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  reporter_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(20) NOT NULL CHECK (reason IN ('harassment','fake_profile','spam','underage','other')),
  details VARCHAR(1000) NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (reporter_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT reports_not_self CHECK (reporter_id <> subject_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admins (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  action VARCHAR(190) NOT NULL,
  target_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (actor_id) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('like','match','message','verification','subscription','reminder','gift','payout')),
  target_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  read_at DATETIME(3) NULL,
  KEY notifications_user_idx (user_id,created_at),
  KEY notifications_unread_user_idx (user_id,read_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
