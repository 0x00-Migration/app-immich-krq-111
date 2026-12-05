-- Immich for Dopame OS · core schema
-- 表名与语义对齐上游 Immich（user / asset / album / tag / person），
-- 因为机器学习与智能搜索按清单要求关闭，向量列与 ML 相关表不迁移。


create table if not exists app_user (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  password_hash text not null,
  is_admin boolean not null default false,
  avatar_color text not null default '#4a7dff',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists session (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_user(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists session_user_idx on session (user_id);

create table if not exists asset (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app_user(id) on delete cascade,
  kind text not null check (kind in ('photo', 'video')),
  source text not null default 'upload' check (source in ('upload', 'demo')),
  original_path text,
  thumb_path text,
  poster_path text,
  file_name text not null,
  mime_type text,
  byte_size bigint not null default 0,
  width integer not null default 0,
  height integer not null default 0,
  taken_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  checksum text,
  make text,
  model text,
  lens text,
  iso integer,
  f_number numeric(6, 2),
  exposure text,
  focal numeric(6, 2),
  latitude double precision,
  longitude double precision,
  city text,
  duration_ms integer,
  is_favorite boolean not null default false,
  archived_at timestamptz,
  deleted_at timestamptz,
  description text,
  -- 演示图库的记录没有文件，缩略图在页面内按 seed 现画；上传的记录有真实文件路径
  demo_seed integer,
  demo_scene text,
  demo_ar numeric(6, 4)
);
create index if not exists asset_timeline_idx on asset (owner_id, taken_at desc) where deleted_at is null;
create index if not exists asset_trash_idx on asset (owner_id, deleted_at) where deleted_at is not null;
create index if not exists asset_checksum_idx on asset (owner_id, checksum);

create table if not exists tag (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#4a7dff'
);

create table if not exists asset_tag (
  asset_id uuid not null references asset(id) on delete cascade,
  tag_id uuid not null references tag(id) on delete cascade,
  primary key (asset_id, tag_id)
);

create table if not exists person (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app_user(id) on delete cascade,
  name text not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists asset_person (
  asset_id uuid not null references asset(id) on delete cascade,
  person_id uuid not null references person(id) on delete cascade,
  primary key (asset_id, person_id)
);

create table if not exists album (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app_user(id) on delete cascade,
  name text not null,
  description text not null default '',
  cover_asset_id uuid references asset(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 新功能：带访问码与有效期的公开分享链接（原项目只能分享给站内用户）
  share_slug text unique,
  share_password_hash text,
  share_expires_at timestamptz
);

create table if not exists album_asset (
  album_id uuid not null references album(id) on delete cascade,
  asset_id uuid not null references asset(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (album_id, asset_id)
);

-- 分享给站内另一个用户：核心功能第 4 条的落点
create table if not exists album_user (
  album_id uuid not null references album(id) on delete cascade,
  user_id uuid not null references app_user(id) on delete cascade,
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  primary key (album_id, user_id)
);

create table if not exists app_setting (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 新功能：存储占用分析的落点，按资产累计的字节数直接可算，无需额外表；
-- 这里只留一张导入日志，供「上传历史 / 失败原因」回溯。
create table if not exists import_job (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user(id) on delete set null,
  file_name text not null,
  status text not null check (status in ('done', 'failed')),
  detail text,
  asset_id uuid references asset(id) on delete set null,
  created_at timestamptz not null default now()
);
