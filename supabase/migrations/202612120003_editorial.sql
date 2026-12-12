-- SAKAN editorial CMS; isolated from all auth/profile tables.
begin;
create table public.article_authors(
 id uuid primary key default gen_random_uuid(),
 display_name text not null,
 bio text not null default '',
 profile_url text,
 verified_credentials boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.article_categories(
 id uuid primary key default gen_random_uuid(),
 slug text not null unique check(slug ~ '^[a-z0-9-]+$'),
 created_at timestamptz not null default now()
);
create table public.article_category_translations(
 category_id uuid not null references public.article_categories(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 name text not null,
 description text not null default '',
 primary key(category_id,locale)
);
create table public.article_tags(
 id uuid primary key default gen_random_uuid(),slug text not null unique
);
create table public.article_tag_translations(
 tag_id uuid not null references public.article_tags(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 name text not null,
 primary key(tag_id,locale)
);
create table public.articles(
 id uuid primary key default gen_random_uuid(),
 seed_key text unique,
 category_id uuid references public.article_categories(id),
 author_id uuid references public.article_authors(id),
 reviewer_id uuid references public.article_authors(id),
 status text not null default 'draft' check(status in ('draft','in_review','scheduled','published','archived')),
 review_status text not null default 'pending' check(review_status in ('pending','in_review','approved','rejected')),
 featured_image_url text,
 published_at timestamptz,
 scheduled_at timestamptz,
 last_reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(status <> 'published' or (review_status='approved' and published_at is not null))
);
create index article_published_idx on public.articles(published_at desc) where status='published';
create index article_category_idx on public.articles(category_id);
create table public.article_translations(
 article_id uuid not null references public.articles(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 title text not null,
 slug text not null check(slug ~ '^[a-z0-9-]+$'),
 excerpt text not null default '',
 sections jsonb not null default '[]'::jsonb,
 direct_answer text not null default '',
 meta_title text not null default '',
 meta_description text not null default '',
 image_alt text not null default '',
 primary_keyword text not null default '',
 secondary_keywords text[] not null default '{}',
 search_intent text not null default '',
 canonical_url text,
 reading_time_minutes smallint not null default 1,
 primary key(article_id,locale),
 unique(locale,slug),
 check(jsonb_typeof(sections)='array')
);
create table public.article_sources(
 id uuid primary key default gen_random_uuid(),
 article_id uuid not null references public.articles(id) on delete cascade,
 title text not null,
 url text not null check(url ~ '^https://'),
 verified_at timestamptz,
 unique(article_id,url)
);
create table public.article_faqs(
 id uuid primary key default gen_random_uuid(),
 article_id uuid not null references public.articles(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 question text not null, answer text not null, position integer not null default 0
);
create table public.article_tag_pivot(
 article_id uuid not null references public.articles(id) on delete cascade,
 tag_id uuid not null references public.article_tags(id) on delete cascade,
 primary key(article_id,tag_id)
);
create table public.article_related(
 article_id uuid not null references public.articles(id) on delete cascade,
 related_article_id uuid not null references public.articles(id) on delete cascade,
 primary key(article_id,related_article_id),
 check(article_id<>related_article_id)
);
create table public.article_revisions(
 id uuid primary key default gen_random_uuid(),
 article_id uuid not null references public.articles(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 snapshot jsonb not null,
 actor_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
-- RLS is enabled on every editorial table; no anon/client grants.
do $$
declare t text;
begin
 foreach t in array array['article_authors','article_categories','article_category_translations',
 'article_tags','article_tag_translations','articles','article_translations','article_sources','article_faqs','article_tag_pivot','article_related','article_revisions']
 loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
 end loop;
end $$;
commit;
