-- SAKAN editorial CMS; isolated from all auth/profile tables.
CREATE TABLE article_authors (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  display_name VARCHAR(120) NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  profile_url TEXT NULL,
  verified_credentials BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_categories (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  slug VARCHAR(190) NOT NULL UNIQUE CHECK (BINARY slug REGEXP '^[a-z0-9-]+$'),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_category_translations (
  category_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) NOT NULL CHECK (locale IN ('ar','en')),
  name VARCHAR(190) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (category_id,locale),
  FOREIGN KEY (category_id) REFERENCES article_categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_tags (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  slug VARCHAR(190) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_tag_translations (
  tag_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) NOT NULL CHECK (locale IN ('ar','en')),
  name VARCHAR(190) NOT NULL,
  PRIMARY KEY (tag_id,locale),
  FOREIGN KEY (tag_id) REFERENCES article_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE articles (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  seed_key VARCHAR(190) NULL UNIQUE,
  category_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  author_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reviewer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','scheduled','published','archived')),
  review_status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','in_review','approved','rejected')),
  featured_image_url TEXT NULL,
  published_at DATETIME(3) NULL,
  scheduled_at DATETIME(3) NULL,
  last_reviewed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY article_published_idx (status,published_at),
  KEY article_category_idx (category_id),
  FOREIGN KEY (category_id) REFERENCES article_categories(id),
  FOREIGN KEY (author_id) REFERENCES article_authors(id),
  FOREIGN KEY (reviewer_id) REFERENCES article_authors(id),
  CONSTRAINT articles_published_reviewed CHECK (status <> 'published' OR (review_status='approved' AND published_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_translations (
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) NOT NULL CHECK (locale IN ('ar','en')),
  title VARCHAR(300) NOT NULL,
  slug VARCHAR(190) NOT NULL CHECK (BINARY slug REGEXP '^[a-z0-9-]+$'),
  excerpt TEXT NOT NULL DEFAULT '',
  sections LONGTEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(sections) AND JSON_TYPE(sections)='ARRAY'),
  direct_answer TEXT NOT NULL DEFAULT '',
  meta_title VARCHAR(300) NOT NULL DEFAULT '',
  meta_description VARCHAR(500) NOT NULL DEFAULT '',
  image_alt VARCHAR(300) NOT NULL DEFAULT '',
  primary_keyword VARCHAR(300) NOT NULL DEFAULT '',
  secondary_keywords LONGTEXT NOT NULL DEFAULT '[]' CHECK (JSON_VALID(secondary_keywords)),
  search_intent VARCHAR(190) NOT NULL DEFAULT '',
  canonical_url TEXT NULL,
  reading_time_minutes SMALLINT NOT NULL DEFAULT 1,
  PRIMARY KEY (article_id,locale),
  UNIQUE KEY article_translations_slug (locale,slug),
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_sources (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(300) NOT NULL,
  url TEXT NOT NULL CHECK (url LIKE 'https://%'),
  verified_at DATETIME(3) NULL,
  url_hash CHAR(64) AS (SHA2(url,256)) PERSISTENT,
  UNIQUE KEY article_sources_url (article_id,url_hash),
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_faqs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) NOT NULL CHECK (locale IN ('ar','en')),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_tag_pivot (
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tag_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (article_id,tag_id),
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES article_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_related (
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  related_article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (article_id,related_article_id),
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
  FOREIGN KEY (related_article_id) REFERENCES articles(id) ON DELETE CASCADE,
  CONSTRAINT article_related_not_self CHECK (article_id <> related_article_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE article_revisions (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  article_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) NOT NULL CHECK (locale IN ('ar','en')),
  snapshot LONGTEXT NOT NULL CHECK (JSON_VALID(snapshot)),
  actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES auth_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
