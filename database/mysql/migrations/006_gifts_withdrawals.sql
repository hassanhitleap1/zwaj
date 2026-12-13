-- Chat gifts paid with purchased coins, recipient earnings in JOD, and staff-paid withdrawals.
CREATE TABLE gift_types (
  id VARCHAR(40) NOT NULL PRIMARY KEY CHECK (BINARY id REGEXP '^[a-z0-9_]{2,40}$'),
  name_ar VARCHAR(40) NOT NULL,
  name_en VARCHAR(40) NOT NULL,
  emoji VARCHAR(8) NOT NULL DEFAULT '🎁',
  coin_cost INT NOT NULL CHECK (coin_cost BETWEEN 1 AND 1000000),
  value_minor INT NOT NULL CHECK (value_minor > 0 AND value_minor % 10 = 0),
  sort_order SMALLINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO gift_types (id,name_ar,name_en,emoji,coin_cost,value_minor,sort_order) VALUES
  ('gift_5','هدية 5 دنانير','5 JOD gift','🌹',170,5000,1),
  ('gift_10','هدية 10 دنانير','10 JOD gift','💐',340,10000,2);
CREATE TABLE gift_settings (
  id BOOLEAN NOT NULL DEFAULT TRUE PRIMARY KEY CHECK (id = 1),
  -- Off until the business has confirmed payout licensing, terms and support with its advisers.
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  fee_percent DECIMAL(5,2) NOT NULL DEFAULT 10 CHECK (fee_percent BETWEEN 0 AND 50),
  hold_days INT NOT NULL DEFAULT 7 CHECK (hold_days BETWEEN 0 AND 60),
  min_withdrawal_minor INT NOT NULL DEFAULT 10000 CHECK (min_withdrawal_minor > 0),
  verified_only BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (updated_by) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO gift_settings (id) VALUES (TRUE);
CREATE TABLE gifts (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  sender_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receiver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  gift_type VARCHAR(40) NOT NULL,
  coin_cost INT NOT NULL CHECK (coin_cost > 0),
  value_minor INT NOT NULL CHECK (value_minor > 0),
  fee_minor INT NOT NULL CHECK (fee_minor >= 0),
  net_minor INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'JOD',
  minor_digits SMALLINT NOT NULL DEFAULT 3,
  request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY gifts_idempotency (sender_id,request_id),
  KEY gifts_receiver_idx (receiver_id,created_at),
  KEY gifts_created_idx (created_at),
  FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (receiver_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (gift_type) REFERENCES gift_types(id),
  CONSTRAINT gifts_net CHECK (net_minor >= 0 AND net_minor + fee_minor = value_minor),
  CONSTRAINT gifts_not_self CHECK (sender_id <> receiver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE messages ADD COLUMN gift_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  ADD FOREIGN KEY (gift_id) REFERENCES gifts(id) ON DELETE SET NULL;

CREATE TABLE earnings_ledger (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  amount_minor INT NOT NULL CHECK (amount_minor <> 0),
  currency CHAR(3) NOT NULL DEFAULT 'JOD',
  minor_digits SMALLINT NOT NULL DEFAULT 3,
  reason VARCHAR(20) NOT NULL CHECK (reason IN ('gift_received','withdrawal','withdrawal_reversed','admin_adjust')),
  ref CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY earnings_ledger_idempotency (user_id,reason,ref),
  KEY earnings_ledger_user_idx (user_id,created_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES auth_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TRIGGER earnings_ledger_no_update BEFORE UPDATE ON earnings_ledger FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'earnings_ledger is append-only';
CREATE TRIGGER earnings_ledger_no_delete BEFORE DELETE ON earnings_ledger FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'earnings_ledger is append-only';
CREATE TABLE payout_methods (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  method VARCHAR(20) NOT NULL CHECK (method IN ('cliq','zaincash','orange_money')),
  account VARCHAR(40) NOT NULL CHECK (CHAR_LENGTH(account) >= 3),
  holder_name VARCHAR(80) NOT NULL CHECK (CHAR_LENGTH(holder_name) >= 2),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id,method),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE withdrawals (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  amount_minor INT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'JOD',
  minor_digits SMALLINT NOT NULL DEFAULT 3,
  method VARCHAR(20) NOT NULL CHECK (method IN ('cliq','zaincash','orange_money')),
  account VARCHAR(40) NOT NULL,
  holder_name VARCHAR(80) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','rejected','cancelled')),
  payout_reference VARCHAR(120) NULL UNIQUE,
  reject_reason VARCHAR(300) NULL,
  reviewer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  resolved_at DATETIME(3) NULL,
  pending_user CHAR(36) CHARACTER SET ascii COLLATE ascii_bin AS (IF(status='pending',user_id,NULL)) VIRTUAL,
  UNIQUE KEY withdrawals_one_pending_idx (pending_user),
  UNIQUE KEY withdrawals_idempotency (user_id,request_id),
  KEY withdrawals_status_idx (status,created_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewer_id) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
