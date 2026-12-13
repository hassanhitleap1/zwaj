-- Daily picks, daily check-in coins with streaks, and reminders.
-- Reminders are queued by the notification worker (src/reminders.ts).
CREATE TABLE engagement_settings (
  id BOOLEAN NOT NULL DEFAULT TRUE PRIMARY KEY CHECK (id = 1),
  checkin_coins INT NOT NULL DEFAULT 2 CHECK (checkin_coins BETWEEN 0 AND 100),
  streak_bonus_every INT NOT NULL DEFAULT 7 CHECK (streak_bonus_every BETWEEN 2 AND 60),
  streak_bonus_coins INT NOT NULL DEFAULT 5 CHECK (streak_bonus_coins BETWEEN 0 AND 1000),
  daily_picks INT NOT NULL DEFAULT 5 CHECK (daily_picks BETWEEN 1 AND 20),
  reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_after_hours INT NOT NULL DEFAULT 24 CHECK (reminder_after_hours BETWEEN 2 AND 168),
  max_reminders_per_day INT NOT NULL DEFAULT 2 CHECK (max_reminders_per_day BETWEEN 0 AND 5),
  updated_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (updated_by) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO engagement_settings (id) VALUES (TRUE);
CREATE TABLE daily_checkins (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  day DATE NOT NULL,
  streak INT NOT NULL CHECK (streak >= 1),
  coins INT NOT NULL CHECK (coins >= 0),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id,day),
  KEY daily_checkins_day_idx (day),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE daily_picks (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  day DATE NOT NULL,
  picks LONGTEXT NOT NULL CHECK (JSON_VALID(picks)),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id,day),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE reminder_log (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(20) NOT NULL CHECK (reason IN ('no_first_message','reply_waiting')),
  ref_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sent_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id,reason,ref_id),
  KEY reminder_log_user_sent_idx (user_id,sent_at),
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
