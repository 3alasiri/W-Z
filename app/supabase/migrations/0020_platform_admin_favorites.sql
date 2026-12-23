-- إدارة المنصة: مراجعة البقالات الجديدة، الباقات والعمولات، إيقاف الحسابات + مفضلة العملاء

-- الباقات
create table if not exists public.plans (
  id text primary key,
  name text not null,
  monthly_fee numeric(12,2) not null default 0 check (monthly_fee >= 0),
  commission_pct numeric(5,2) not null default 0 check (commission_pct between 0 and 50),
  features text[] not null default '{}',
  sort int not null default 0
);
alter table public.plans enable row level security;
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select to authenticated using (true);
insert into public.plans(id, name, monthly_fee, commission_pct, features, sort) values
  ('basic', 'الأساسية', 0, 8, '{"تطبيق الطلبات للعملاء","نقطة بيع","حتى 300 منتج"}', 1),
  ('grow', 'النمو', 149, 5, '{"كل مزايا الأساسية","المستودعات والموردون","العروض والقسائم والإحصائيات"}', 2),
  ('pro', 'الاحترافية', 299, 3, '{"كل مزايا النمو","فروع متعددة","المساعد الذكي والتنبؤات"}', 3)
on conflict (id) do nothing;

-- حالة المراجعة والباقة لكل بقالة (الحالية معتمدة)
alter table public.stores
  add column if not exists review_status text not null default 'approved' check (review_status in ('pending', 'approved', 'rejected')),
  add column if not exists review_note text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists plan text not null default 'basic' references public.plans(id);

-- البقالة الجديدة تنتظر اعتماد المنصة قبل ظهورها للعملاء
create or replace function public._store_pending() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then new.review_status := 'pending'; new.is_active := false; end if;
  return new;
end $$;
drop trigger if exists stores_pending on public.stores;
create trigger stores_pending before insert on public.stores for each row execute function public._store_pending();

-- الباقة وحالة المراجعة لا يغيّرها إلا مدير المنصة
create or replace function public._guard_store_admin_cols() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_platform_admin()
     and (new.plan is distinct from old.plan or new.review_status is distinct from old.review_status) then
    raise exception 'الباقة واعتماد البقالة من صلاحية إدارة المنصة';
  end if;
  return new;
end $$;
drop trigger if exists stores_guard_admin on public.stores;
create trigger stores_guard_admin before update on public.stores for each row execute function public._guard_store_admin_cols();
revoke execute on function public._store_pending(), public._guard_store_admin_cols() from anon, authenticated, public;

-- إيقاف حساب مستخدم: يفقد الوصول لكل البقالات
create table if not exists public.suspended_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);
alter table public.suspended_users enable row level security;

do $do$
declare def text;
begin
  def := pg_get_functiondef('public.has_store_role(uuid, public.store_role[])'::regprocedure);
  if position('suspended_users' in def) = 0 then
    def := replace(def, 'where m.store_id = p_store and m.user_id = auth.uid()',
      'where m.store_id = p_store and m.user_id = auth.uid() and not exists(select 1 from suspended_users su where su.user_id = auth.uid())');
    if position('suspended_users' in def) = 0 then raise exception 'has_store_role patch failed'; end if;
    execute def;
  end if;
end $do$;

-- قائمة البقالات للمدير مع المراجعة والباقة والعمولة
drop function if exists public.admin_stores();
create function public.admin_stores()
returns table(id uuid, name text, slug text, district text, city text, is_active boolean, accepting_orders boolean,
  created_at timestamptz, owner_email text, owner_phone text, members bigint, products bigint, sales_30d numeric, invoices_30d bigint,
  orders_30d bigint, online_30d numeric, last_activity timestamptz, review_status text, review_note text, plan text, vat_number text, cr_number text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه الصفحة لمدير المنصة فقط'; end if;
  return query
  select s.id, s.name, s.slug, s.district, s.city, s.is_active, s.accepting_orders, s.created_at,
    (select u.email::text from store_members m join auth.users u on u.id = m.user_id where m.store_id = s.id and m.role = 'owner' limit 1),
    s.phone,
    (select count(*) from store_members m where m.store_id = s.id),
    (select count(*) from products p where p.store_id = s.id and p.active),
    coalesce((select sum(x.total) from sales x where x.store_id = s.id and x.created_at > now() - interval '30 days'), 0),
    (select count(*) from sales x where x.store_id = s.id and x.created_at > now() - interval '30 days'),
    (select count(*) from orders o where o.store_id = s.id and o.created_at > now() - interval '30 days'),
    coalesce((select sum(o.total) from orders o where o.store_id = s.id and o.status = 'delivered' and o.created_at > now() - interval '30 days'), 0),
    greatest((select max(x.created_at) from sales x where x.store_id = s.id), (select max(o.created_at) from orders o where o.store_id = s.id)),
    s.review_status, s.review_note, s.plan, s.vat_number, s.cr_number
  from stores s order by (s.review_status = 'pending') desc, s.created_at desc;
end $$;

create or replace function public.admin_review_store(p_store uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه العملية لمدير المنصة فقط'; end if;
  update stores set review_status = case when p_approve then 'approved' else 'rejected' end, is_active = p_approve,
    review_note = nullif(trim(p_note), ''), reviewed_at = now() where id = p_store;
  if not found then raise exception 'المتجر غير موجود'; end if;
end $$;

create or replace function public.admin_set_store_plan(p_store uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه العملية لمدير المنصة فقط'; end if;
  update stores set plan = p_plan where id = p_store;
  if not found then raise exception 'المتجر غير موجود'; end if;
end $$;

create or replace function public.admin_save_plan(p_id text, p_fee numeric, p_pct numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه العملية لمدير المنصة فقط'; end if;
  update plans set monthly_fee = p_fee, commission_pct = p_pct where id = p_id;
  if not found then raise exception 'الباقة غير موجودة'; end if;
end $$;

-- الحسابات: كل مستخدمي المنصة مع أدوارهم
create or replace function public.admin_users()
returns table(id uuid, email text, phone text, created_at timestamptz, last_sign_in_at timestamptz, is_admin boolean, suspended boolean,
  roles jsonb, customer_of bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه الصفحة لمدير المنصة فقط'; end if;
  return query
  select u.id, u.email::text, u.phone::text, u.created_at, u.last_sign_in_at,
    exists(select 1 from platform_admins a where a.user_id = u.id),
    exists(select 1 from suspended_users su where su.user_id = u.id),
    coalesce((select jsonb_agg(jsonb_build_object('store', s.name, 'role', m.role)) from store_members m join stores s on s.id = m.store_id where m.user_id = u.id), '[]'),
    (select count(*) from customers c where c.user_id = u.id)
  from auth.users u order by u.created_at desc limit 1000;
end $$;

create or replace function public.admin_set_user_suspended(p_user uuid, p_suspend boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'هذه العملية لمدير المنصة فقط'; end if;
  if p_user = auth.uid() then raise exception 'لا يمكنك إيقاف حسابك'; end if;
  if exists(select 1 from platform_admins where user_id = p_user) then raise exception 'لا يمكن إيقاف مدير منصة'; end if;
  if p_suspend then insert into suspended_users(user_id, reason) values (p_user, nullif(trim(p_reason), '')) on conflict (user_id) do update set reason = excluded.reason;
  else delete from suspended_users where user_id = p_user; end if;
end $$;

-- هل الحساب الحالي موقوف (لعرض رسالة واضحة)
create or replace function public.am_suspended() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from suspended_users where user_id = auth.uid());
$$;

revoke execute on function public.admin_stores(), public.admin_review_store(uuid, boolean, text), public.admin_set_store_plan(uuid, text),
  public.admin_save_plan(text, numeric, numeric), public.admin_users(), public.admin_set_user_suspended(uuid, boolean, text), public.am_suspended() from anon, public;
grant execute on function public.admin_stores(), public.admin_review_store(uuid, boolean, text), public.admin_set_store_plan(uuid, text),
  public.admin_save_plan(text, numeric, numeric), public.admin_users(), public.admin_set_user_suspended(uuid, boolean, text), public.am_suspended() to authenticated;

-- مفضلة العميل
create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
alter table public.favorites enable row level security;
drop policy if exists favorites_own on public.favorites;
create policy favorites_own on public.favorites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
