-- Coins wallet, coin packs, Stripe/HyperPay payments and admin-managed provider settings.
CREATE TABLE coin_packs (
  id VARCHAR(40) NOT NULL PRIMARY KEY CHECK (BINARY id REGEXP '^[a-z0-9_]{2,40}$'),
  coins INT NOT NULL CHECK (coins BETWEEN 1 AND 100000),
  sort_order SMALLINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE coin_pack_prices (
  pack_id VARCHAR(40) NOT NULL,
  country CHAR(2) NOT NULL CHECK (BINARY country REGEXP '^[A-Z]{2}$'),
  currency CHAR(3) NOT NULL,
  amount_minor INT NOT NULL CHECK (amount_minor > 0),
  minor_digits SMALLINT NOT NULL CHECK (minor_digits BETWEEN 0 AND 3),
  PRIMARY KEY (pack_id,country),
  FOREIGN KEY (pack_id) REFERENCES coin_packs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- Experimental prices to test, not market facts. Admin can change them.
INSERT INTO coin_packs (id,coins,sort_order) VALUES ('starter',50,1),('popular',150,2),('value',400,3);
INSERT INTO coin_pack_prices VALUES
 ('starter','JO','JOD',1990,3),('popular','JO','JOD',4990,3),('value','JO','JOD',11990,3),
 ('starter','SA','SAR',1500,2),('popular','SA','SAR',3900,2),('value','SA','SAR',8900,2),
 ('starter','AE','AED',1500,2),('popular','AE','AED',3900,2),('value','AE','AED',8900,2);

CREATE TABLE coin_costs (
  action VARCHAR(30) NOT NULL PRIMARY KEY CHECK (action IN ('priority_like','extra_like','boost','reveal_likes_day')),
  cost INT NOT NULL CHECK (cost BETWEEN 1 AND 10000),
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO coin_costs VALUES ('priority_like',10,TRUE),('extra_like',2,TRUE),('boost',25,TRUE),('reveal_likes_day',15,TRUE);

-- Balance is derived from an append-only ledger; the wallet is a cached sum the API updates
-- in the same transaction as the ledger row (src/coins.ts). The CHECKs reject an overspend.
CREATE TABLE coin_wallets (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  balance INT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  purchased_balance INT NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT coin_wallets_purchased CHECK (purchased_balance BETWEEN 0 AND balance),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE coin_ledger (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  delta INT NOT NULL CHECK (delta <> 0),
  purchased_delta INT NOT NULL DEFAULT 0,
  reason VARCHAR(20) NOT NULL CHECK (reason IN ('purchase','spend','plan_grant','checkin','admin_adjust','refund','gift')),
  ref VARCHAR(200) NOT NULL CHECK (CHAR_LENGTH(ref) >= 1),
  detail VARCHAR(200) NOT NULL DEFAULT '',
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY coin_ledger_idempotency (user_id,reason,ref),
  KEY coin_ledger_user_idx (user_id,created_at),
  CONSTRAINT coin_ledger_purchased CHECK (purchased_delta BETWEEN LEAST(delta,0) AND GREATEST(delta,0)),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES auth_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TRIGGER coin_ledger_no_update BEFORE UPDATE ON coin_ledger FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'coin_ledger is append-only';
CREATE TRIGGER coin_ledger_no_delete BEFORE DELETE ON coin_ledger FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'coin_ledger is append-only';

CREATE TABLE like_reveals (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY like_reveals_user_idx (user_id,ends_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT like_reveals_period CHECK (ends_at > created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Secrets are AES-256-GCM ciphertext made by the API with PAYMENT_CONFIG_KEY.
CREATE TABLE payment_providers (
  id VARCHAR(10) NOT NULL PRIMARY KEY CHECK (id IN ('stripe','hyperpay')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mode VARCHAR(4) NOT NULL DEFAULT 'test' CHECK (mode IN ('test','live')),
  public_config LONGTEXT NOT NULL DEFAULT '{}' CHECK (JSON_VALID(public_config)),
  secret_ciphertext TEXT NULL,
  secret_hint VARCHAR(8) NULL,
  webhook_secret_ciphertext TEXT NULL,
  webhook_secret_hint VARCHAR(8) NULL,
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (updated_by) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO payment_providers (id) VALUES ('stripe'),('hyperpay');
CREATE TABLE payment_settings (
  id BOOLEAN NOT NULL DEFAULT TRUE PRIMARY KEY CHECK (id = 1),
  mobile_purchases_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  web_return_url VARCHAR(500) NULL CHECK (web_return_url IS NULL OR web_return_url LIKE 'https://%'),
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (updated_by) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO payment_settings (id) VALUES (TRUE);

CREATE TABLE payments (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider VARCHAR(10) NOT NULL,
  mode VARCHAR(4) NOT NULL CHECK (mode IN ('test','live')),
  kind VARCHAR(5) NOT NULL CHECK (kind IN ('coins','plan')),
  pack_id VARCHAR(40) NULL,
  plan_id VARCHAR(20) NULL CHECK (plan_id IS NULL OR plan_id <> 'free'),
  coins INT NULL CHECK (coins IS NULL OR coins > 0),
  amount_minor INT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL,
  minor_digits SMALLINT NOT NULL CHECK (minor_digits BETWEEN 0 AND 3),
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','expired')),
  provider_ref VARCHAR(190) NULL,
  provider_account VARCHAR(64) NULL,
  failure_code VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at DATETIME(3) NULL,
  UNIQUE KEY payments_provider_ref (provider,provider_ref),
  KEY payments_user_idx (user_id,created_at),
  KEY payments_status_idx (status,created_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (provider) REFERENCES payment_providers(id),
  FOREIGN KEY (pack_id) REFERENCES coin_packs(id),
  FOREIGN KEY (plan_id) REFERENCES plans(id),
  CONSTRAINT payments_kind_fields CHECK ((kind='coins' AND pack_id IS NOT NULL AND coins IS NOT NULL AND plan_id IS NULL) OR (kind='plan' AND plan_id IS NOT NULL AND pack_id IS NULL AND coins IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE subscription_requests ADD COLUMN payment_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  ADD FOREIGN KEY (payment_id) REFERENCES payments(id);
