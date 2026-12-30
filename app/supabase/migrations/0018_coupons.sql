-- القسائم (كوبونات الخصم) + عروض الأقسام + ربط الخصم بالطلب والفاتورة والقيود

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9_-]{3,20}$'),
  title text,
  kind text not null check (kind in ('pct','amount')),
  value numeric(10,2) not null check (value > 0),
  max_discount numeric(10,2) check (max_discount is null or max_discount > 0),
  min_order numeric(10,2) not null default 0 check (min_order >= 0),
  max_uses int check (max_uses is null or max_uses > 0),
  per_customer int not null default 1 check (per_customer > 0),
  used_count int not null default 0,
  is_public boolean not null default true,
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'pct' or value <= 90),
  unique (store_id, code)
);
alter table public.coupons enable row level security;
create policy coupons_staff on public.coupons for all to authenticated
  using (has_store_role(store_id, '{owner,manager}')) with check (has_store_role(store_id, '{owner,manager}'));

alter table public.orders add column coupon_id uuid references public.coupons(id), add column discount numeric(12,2) not null default 0;
alter table public.sales add column discount numeric(12,2) not null default 0;

create or replace function public._coupon_amount(c public.coupons, p_sub numeric) returns numeric
language sql immutable as $$
  select greatest(0, least(p_sub, coalesce(c.max_discount, 1e9),
    case c.kind when 'pct' then round(p_sub * c.value / 100, 2) else c.value end));
$$;

create or replace function public._coupon_find(p_store uuid, p_code text, p_sub numeric, p_cust uuid) returns public.coupons
language plpgsql security definer set search_path = public as $$
declare c coupons%rowtype;
begin
  select * into c from coupons where store_id = p_store and code = upper(trim(p_code)) for update;
  if c.id is null or not c.active then raise exception 'القسيمة غير صالحة'; end if;
  if now() < c.starts_at or (c.ends_at is not null and now() > c.ends_at) then raise exception 'القسيمة منتهية أو لم تبدأ بعد'; end if;
  if c.max_uses is not null and c.used_count >= c.max_uses then raise exception 'نفدت مرات استخدام القسيمة'; end if;
  if p_sub < c.min_order then raise exception 'القسيمة تتطلب طلبًا بقيمة % ر.س على الأقل', c.min_order; end if;
  if p_cust is not null and (select count(*) from orders where coupon_id = c.id and customer_id = p_cust and status <> 'cancelled') >= c.per_customer then
    raise exception 'استخدمت هذه القسيمة من قبل'; end if;
  return c;
end $$;

-- معاينة القسيمة في السلة
create or replace function public.check_coupon(p_slug text, p_code text, p_subtotal numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; c coupons%rowtype; v_cust uuid;
begin
  select * into s from stores where slug = lower(p_slug) and is_active;
  if s.id is null then return jsonb_build_object('ok', false, 'msg', 'المتجر غير موجود'); end if;
  if auth.uid() is not null then select id into v_cust from customers where store_id = s.id and user_id = auth.uid(); end if;
  begin
    c := _coupon_find(s.id, p_code, coalesce(p_subtotal, 0), v_cust);
  exception when others then return jsonb_build_object('ok', false, 'msg', sqlerrm); end;
  return jsonb_build_object('ok', true, 'code', c.code, 'title', c.title, 'discount', _coupon_amount(c, coalesce(p_subtotal, 0)));
end $$;

-- القسائم المعلنة لصفحة البقالة
create or replace function public.shop_coupons(p_slug text)
returns table(code text, title text, kind text, value numeric, max_discount numeric, min_order numeric, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.code, c.title, c.kind, c.value, c.max_discount, c.min_order, c.ends_at
  from coupons c join stores s on s.id = c.store_id
  where s.slug = lower(p_slug) and s.is_active and c.active and c.is_public and now() >= c.starts_at
    and (c.ends_at is null or now() <= c.ends_at) and (c.max_uses is null or c.used_count < c.max_uses)
  order by c.created_at desc limit 10;
$$;

-- إعادة مرات الاستخدام عند إلغاء الطلب
create or replace function public._coupon_release() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.coupon_id is not null and new.status = 'cancelled' and old.status <> 'cancelled' then
    update coupons set used_count = greatest(0, used_count - 1) where id = new.coupon_id;
  end if;
  return new;
end $$;
create trigger orders_coupon_release after update of status on public.orders
  for each row execute function public._coupon_release();

-- إعادة حساب الطلب بعد التجهيز مع الخصم
create or replace function public._recalc_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_t numeric; v_d numeric := 0; c coupons%rowtype; o orders%rowtype;
begin
  select * into o from orders where id = p_order;
  select coalesce(sum(round(qty * unit_price, 2)), 0) into v_t from order_items where order_id = p_order;
  if o.coupon_id is not null then select * into c from coupons where id = o.coupon_id; v_d := _coupon_amount(c, v_t); end if;
  update orders set items_total = v_t, discount = v_d, total = v_t + delivery_fee - v_d where id = p_order;
end $$;

-- عرض على قسم كامل
create or replace function public.create_category_offer(p_category uuid, p_pct numeric, p_days int, p_reason text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_store uuid; p record; n int := 0;
begin
  select store_id into v_store from categories where id = p_category;
  if v_store is null then raise exception 'القسم غير موجود'; end if;
  if not has_store_role(v_store, '{owner,manager}') then raise exception 'للمالك أو المدير فقط'; end if;
  for p in select id from products where category_id = p_category and active loop
    perform create_offer(p.id, p_pct, p_days, p_reason); n := n + 1;
  end loop;
  return n;
end $$;

do $do$
declare def text;
begin
  -- _sale_core: معامل خصم يُطرح من الإيراد قبل احتساب الضريبة
  def := pg_get_functiondef('public._sale_core(uuid,jsonb,text,uuid,numeric,uuid)'::regprocedure);
  def := replace(def, 'p_order uuid)', 'p_order uuid, p_discount numeric DEFAULT 0)');
  def := replace(def, 'v_no bigint;', 'v_no bigint; v_disc numeric := 0;');
  def := replace(def, 'v_sub := round(v_total / (1 + v_rate/100), 2);',
    'v_disc := least(greatest(coalesce(p_discount, 0), 0), v_total); v_total := v_total - v_disc; v_sub := round(v_total / (1 + v_rate/100), 2);');
  def := replace(def, 'delivery_fee = coalesce(p_fee,0)', 'delivery_fee = coalesce(p_fee,0), discount = v_disc');
  if position('discount = v_disc' in def) = 0 or position('v_total := v_total - v_disc' in def) = 0 or position('p_discount numeric' in def) = 0
    then raise exception '_sale_core patch failed'; end if;
  drop function public._sale_core(uuid,jsonb,text,uuid,numeric,uuid);
  execute def;

  def := pg_get_functiondef('public.set_order_status(uuid,public.order_status,text)'::regprocedure);
  def := replace(def, 'o.delivery_fee, o.id)', 'o.delivery_fee, o.id, o.discount)');
  if position('o.discount)' in def) = 0 then raise exception 'set_order_status patch failed'; end if;
  execute def;

  def := pg_get_functiondef('public.place_order(text,jsonb,text,text,text,text,text,float8,float8,text)'::regprocedure);
  def := replace(def, 'p_notes text DEFAULT NULL::text)', 'p_notes text DEFAULT NULL::text, p_coupon text DEFAULT NULL::text)');
  def := replace(def, 'declare s stores%rowtype;', 'declare v_cp coupons%rowtype; v_disc numeric := 0; s stores%rowtype;');
  def := replace(def, 'update orders set items_total = v_total, total = v_total + v_fee where id = v_order;',
    'if coalesce(trim(p_coupon), '''') <> '''' then
    v_cp := _coupon_find(s.id, p_coupon, v_total, v_cust);
    v_disc := _coupon_amount(v_cp, v_total);
    update coupons set used_count = used_count + 1 where id = v_cp.id;
  end if;
  update orders set items_total = v_total, coupon_id = v_cp.id, discount = v_disc, total = v_total + v_fee - v_disc where id = v_order;');
  if position('p_coupon text' in def) = 0 or position('_coupon_find' in def) = 0 then raise exception 'place_order patch failed'; end if;
  drop function public.place_order(text,jsonb,text,text,text,text,text,float8,float8,text);
  execute def;
end $do$;

revoke execute on function public._coupon_amount(public.coupons,numeric), public._coupon_find(uuid,text,numeric,uuid),
  public._coupon_release(), public._recalc_order(uuid), public._sale_core(uuid,jsonb,text,uuid,numeric,uuid,numeric)
  from anon, authenticated, public;
revoke execute on function public.place_order(text,jsonb,text,text,text,text,text,float8,float8,text,text),
  public.create_category_offer(uuid,numeric,int,text) from anon, public;
grant execute on function public.place_order(text,jsonb,text,text,text,text,text,float8,float8,text,text),
  public.create_category_offer(uuid,numeric,int,text) to authenticated;
grant execute on function public.check_coupon(text,text,numeric), public.shop_coupons(text) to anon, authenticated;
