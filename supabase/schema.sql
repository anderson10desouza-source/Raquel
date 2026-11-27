-- Schema do banco de dados Supabase para Raquel Hamburgueria
-- Execute este script no SQL Editor do seu projeto Supabase.

create table if not exists public.store_settings (
  id text primary key default 'main',
  store_open boolean not null default true,
  is_locked boolean not null default false,
  expiry_date text not null default '10/12/2026 23:59',
  paused_ids jsonb not null default '["coca-1l"]'::jsonb,
  current_key text not null default '',
  orders_today_base integer not null default 0,
  revenue_today_base numeric(10, 2) not null default 0.00,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  order_code text not null unique,
  customer_name text not null,
  customer_phone text not null,
  delivery_mode text not null check (delivery_mode in ('entrega', 'retirada')),
  delivery_address text not null default '',
  delivery_neighborhood text not null default '',
  delivery_reference text not null default '',
  payment_method text not null check (payment_method in ('Pix', 'Cartão', 'Dinheiro')),
  change_for text not null default '',
  order_notes text not null default '',
  status text not null check (status in ('Novo', 'Em preparo', 'Pronto')) default 'Novo',
  items_summary text not null,
  address_or_note text not null,
  total numeric(10, 2) not null check (total > 0),
  created_at_label text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_created_at on public.orders (created_at desc);
create index if not exists idx_orders_status on public.orders (status);

create table if not exists public.vendor_access (
  id text primary key default 'vendor_panel',
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_roles (
  email text primary key,
  login text not null,
  name text not null,
  role text not null check (role in ('vendedor', 'administrador')),
  created_at timestamptz not null default now()
);

-- Ativa Row Level Security (acesso feito pelo backend com SUPABASE_SECRET_KEY)
alter table public.store_settings enable row level security;
alter table public.orders enable row level security;
alter table public.vendor_access enable row level security;
alter table public.staff_roles enable row level security;

-- Garante registro inicial da loja
insert into public.store_settings (
  id, store_open, is_locked, expiry_date, paused_ids, current_key, orders_today_base, revenue_today_base
) values (
  'main', true, false, '10/12/2026 23:59', '["coca-1l"]'::jsonb, '', 0, 0.00
) on conflict (id) do nothing;
