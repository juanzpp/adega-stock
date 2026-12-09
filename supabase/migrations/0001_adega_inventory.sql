-- Adega inventory foundation. Apply only to a NEW, dedicated Supabase project.
create extension if not exists pgcrypto;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  category text,
  volume text,
  image_url text,
  sale_price_cents bigint not null default 0 check (sale_price_cents >= 0),
  average_cost_cents bigint not null default 0 check (average_cost_cents >= 0),
  low_stock_threshold integer not null default 0 check (low_stock_threshold >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_packagings (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  label text not null,
  barcode text unique,
  units_per_package integer not null check (units_per_package > 0),
  is_base_unit boolean not null default false,
  created_at timestamptz not null default now(),
  unique(product_id, label)
);

create table if not exists public.stock (
  product_id uuid primary key references public.products(id) on delete restrict,
  physical_quantity integer not null default 0 check (physical_quantity >= 0),
  reserved_quantity integer not null default 0 check (reserved_quantity >= 0 and reserved_quantity <= physical_quantity),
  updated_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  movement_type text not null check (movement_type in ('entry','exit','sale','return','adjustment')),
  reason text not null,
  source text not null default 'manual' check (source in ('manual','purchase','order','return','inventory')),
  reference_id uuid,
  created_by uuid not null references auth.users(id),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movement_items (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references public.stock_movements(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  packaging_id uuid references public.product_packagings(id) on delete restrict,
  package_quantity integer not null default 0 check (package_quantity >= 0),
  loose_quantity integer not null default 0 check (loose_quantity >= 0),
  units_per_package integer not null check (units_per_package > 0),
  total_base_units integer not null check (total_base_units > 0),
  unit_cost_per_package_cents bigint check (unit_cost_per_package_cents >= 0),
  unit_cost_cents bigint check (unit_cost_cents >= 0)
);

create table if not exists public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  status text not null default 'reserved' check (status in ('reserved','committed','released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_product_packagings_barcode on public.product_packagings(barcode);
create index if not exists idx_movements_created_at on public.stock_movements(created_at desc);
create index if not exists idx_movement_items_product on public.stock_movement_items(product_id);
create index if not exists idx_reservations_order on public.stock_reservations(order_id);

alter table public.products enable row level security;
alter table public.product_packagings enable row level security;
alter table public.stock enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_movement_items enable row level security;
alter table public.stock_reservations enable row level security;

do $$
declare t text;
begin
  foreach t in array array['products','product_packagings','stock','stock_movements','stock_movement_items','stock_reservations']
  loop
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated using ((auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'') with check ((auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'')',
      t
    );
  end loop;
end $$;

grant select, insert, update, delete on public.products, public.product_packagings,
  public.stock, public.stock_movements, public.stock_movement_items, public.stock_reservations
to authenticated;

create or replace function public.lookup_product_by_barcode(p_barcode text)
returns table (
  product_id uuid, name text, brand text, volume text,
  physical_quantity integer, reserved_quantity integer
)
language sql
security invoker
set search_path = ''
as $$
  select p.id, p.name, p.brand, p.volume,
         coalesce(s.physical_quantity,0), coalesce(s.reserved_quantity,0)
  from public.product_packagings b
  join public.products p on p.id = b.product_id
  left join public.stock s on s.product_id = p.id
  where b.barcode = p_barcode and p.active = true
  limit 1;
$$;

grant execute on function public.lookup_product_by_barcode(text) to authenticated;

create or replace function public.record_stock_movement(
  p_movement_type text,
  p_reason text,
  p_items jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_movement_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_packages integer;
  v_loose integer;
  v_factor integer;
  v_total integer;
  v_cost_package bigint;
  v_old_qty integer;
  v_old_cost bigint;
  v_new_cost bigint;
begin
  if auth.uid() is null or (auth.jwt() -> 'app_metadata' ->> 'role') <> 'admin' then
    raise exception 'Acesso restrito ao administrador';
  end if;
  if p_movement_type not in ('entry','exit') then
    raise exception 'Tipo de movimentação inválido';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Informe pelo menos um produto';
  end if;

  insert into public.stock_movements(movement_type, reason, source, created_by)
  values (p_movement_type, p_reason, case when p_movement_type='entry' then 'purchase' else 'manual' end, auth.uid())
  returning id into v_movement_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_packages := greatest(coalesce((v_item->>'package_quantity')::integer,0),0);
    v_loose := greatest(coalesce((v_item->>'loose_quantity')::integer,0),0);
    v_factor := (v_item->>'units_per_package')::integer;
    v_cost_package := nullif(v_item->>'unit_cost_per_package_cents','')::bigint;
    if v_factor is null or v_factor < 1 then raise exception 'Conversão de embalagem inválida'; end if;
    v_total := v_packages * v_factor + v_loose;
    if v_total < 1 then raise exception 'Quantidade deve ser maior que zero'; end if;

    insert into public.stock(product_id) values(v_product_id) on conflict do nothing;
    select physical_quantity into v_old_qty from public.stock where product_id=v_product_id for update;

    if p_movement_type='exit' and v_old_qty < v_total then
      raise exception 'Estoque físico insuficiente para o produto %', v_product_id;
    end if;

    if p_movement_type='entry' then
      if v_cost_package is null or v_cost_package < 0 then raise exception 'Informe o custo de compra por embalagem'; end if;
      select average_cost_cents into v_old_cost from public.products where id=v_product_id for update;
      v_new_cost := case when (v_old_qty + v_total) = 0 then 0
        else round(((v_old_qty::numeric * coalesce(v_old_cost,0)) +
          (v_packages::numeric * v_cost_package) +
          (v_loose::numeric * (v_cost_package / v_factor)) ) / (v_old_qty + v_total))::bigint end;
      update public.products set average_cost_cents=v_new_cost, updated_at=now() where id=v_product_id;
      update public.stock set physical_quantity=physical_quantity+v_total, updated_at=now() where product_id=v_product_id;
    else
      update public.stock set physical_quantity=physical_quantity-v_total, updated_at=now() where product_id=v_product_id;
    end if;

    insert into public.stock_movement_items(
      movement_id,product_id,package_quantity,loose_quantity,units_per_package,
      total_base_units,unit_cost_per_package_cents,unit_cost_cents
    ) values (
      v_movement_id,v_product_id,v_packages,v_loose,v_factor,v_total,
      v_cost_package,case when v_cost_package is null then null else (v_cost_package / v_factor) end
    );
  end loop;
  return v_movement_id;
end;
$$;

grant execute on function public.record_stock_movement(text,text,jsonb) to authenticated;
