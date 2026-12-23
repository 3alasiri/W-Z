-- إعدادات شاملة للبقالة + تحليلات لكل بقالة + تحويل المخزون بين المواقع

alter table public.stores
  add column if not exists cr_number text,
  add column if not exists email text,
  add column if not exists whatsapp text,
  add column if not exists prices_include_vat boolean not null default true,
  add column if not exists open_time time,
  add column if not exists close_time time,
  add column if not exists prep_minutes int not null default 20 check (prep_minutes between 0 and 240),
  add column if not exists pickup_enabled boolean not null default true,
  add column if not exists pay_cash boolean not null default true,
  add column if not exists pay_card boolean not null default true,
  add column if not exists pay_online boolean not null default true,
  add column if not exists popup_enabled boolean not null default true,
  add column if not exists ai_recs boolean not null default true,
  add column if not exists low_stock_alerts boolean not null default true,
  add column if not exists receipt_footer text;

create or replace function public._store_open(o time, c time) returns boolean
language sql stable set search_path = public as $$
  select case when o is null or c is null or o = c then true
    when o < c then (now() at time zone 'Asia/Riyadh')::time between o and c
    else (now() at time zone 'Asia/Riyadh')::time >= o or (now() at time zone 'Asia/Riyadh')::time <= c end;
$$;

-- ما يظهر للعميل من إعدادات البقالة
create or replace function public.shop_store(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'slug', slug, 'name', name, 'phone', phone, 'address', address,
    'district', district, 'city', city,
    'delivery_fee', delivery_fee, 'min_order', min_order, 'radius_km', delivery_radius_km,
    'accepting_orders', accepting_orders, 'has_location', lat is not null,
    'open_time', open_time, 'close_time', close_time, 'prep_minutes', prep_minutes, 'whatsapp', whatsapp,
    'pickup_enabled', pickup_enabled, 'pay_cash', pay_cash, 'pay_card', pay_card, 'pay_online', pay_online,
    'popup_enabled', popup_enabled, 'ai_recs', ai_recs,
    'is_open', _store_open(open_time, close_time))
  from stores where slug = lower(p_slug) and is_active;
$$;

-- فرض إعدادات البقالة على الطلبات الجديدة
create or replace function public._order_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare s stores;
begin
  select * into s from stores where id = new.store_id;
  if not _store_open(s.open_time, s.close_time) then raise exception 'البقالة مغلقة الآن، أوقات العمل % - %', to_char(s.open_time, 'HH24:MI'), to_char(s.close_time, 'HH24:MI'); end if;
  if new.fulfillment = 'pickup' and not s.pickup_enabled then raise exception 'الاستلام من المتجر غير متاح'; end if;
  if new.payment_status = 'pending' then
    if not s.pay_online then raise exception 'الدفع الإلكتروني غير متاح'; end if;
  elsif new.payment_method = 'cash' and not s.pay_cash then raise exception 'الدفع نقدًا غير متاح';
  elsif new.payment_method = 'card' and not s.pay_card then raise exception 'الدفع بالبطاقة عند الاستلام غير متاح';
  end if;
  return new;
end $$;
drop trigger if exists orders_rules on public.orders;
create trigger orders_rules before insert on public.orders for each row execute function public._order_rules();

-- تحويل كمية من دفعة إلى موقع آخر (يحافظ على الصلاحية والتكلفة)
create or replace function public.transfer_stock(p_batch uuid, p_location uuid, p_qty numeric) returns void
language plpgsql security definer set search_path = public as $$
declare b batches;
begin
  select * into b from batches where id = p_batch for update;
  if b.id is null or not has_store_role(b.store_id, '{owner,manager,stock}') then raise exception 'غير مصرح'; end if;
  if not exists(select 1 from locations where id = p_location and store_id = b.store_id) then raise exception 'موقع غير صالح'; end if;
  if p_location = b.location_id then raise exception 'اختر موقعًا مختلفًا'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > b.qty then raise exception 'الكمية غير صالحة (المتاح %)', b.qty; end if;
  update batches set qty = qty - p_qty where id = b.id;
  insert into batches(store_id, product_id, location_id, qty, expiry_date, unit_cost, received_at)
    values (b.store_id, b.product_id, p_location, p_qty, b.expiry_date, b.unit_cost, b.received_at);
  insert into stock_movements(store_id, product_id, batch_id, type, qty, ref)
    values (b.store_id, b.product_id, b.id, 'transfer', p_qty, 'تحويل إلى ' || (select name from locations where id = p_location));
end $$;

-- تحليلات البقالة لفترة (بالأيام) مع مقارنة بالفترة السابقة
create or replace function public.store_analytics(p_store uuid, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := greatest(1, least(coalesce(p_days, 30), 365)); since timestamptz; prev timestamptz; r jsonb; st stores;
begin
  if not has_store_role(p_store, '{owner,manager}') then raise exception 'غير مصرح'; end if;
  select * into st from stores where id = p_store;
  since := date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh' - make_interval(days => d - 1);
  prev := since - make_interval(days => d);
  with s as (select * from sales where store_id = p_store and created_at >= since),
  sp as (select * from sales where store_id = p_store and created_at >= prev and created_at < since),
  it as (select i.*, s.created_at, coalesce(i.base_qty, i.qty) bq from sale_items i join s on s.id = i.sale_id),
  o as (select * from orders where store_id = p_store and created_at >= since)
  select jsonb_build_object(
    'days', d, 'vat_rate', st.vat_rate,
    'kpi', (select jsonb_build_object('revenue', coalesce(sum(total), 0), 'net', coalesce(sum(subtotal), 0), 'vat', coalesce(sum(vat), 0),
        'invoices', count(*), 'avg', coalesce(avg(total), 0), 'discount', coalesce(sum(discount), 0),
        'online', coalesce(sum(total) filter (where order_id is not null), 0), 'online_n', count(*) filter (where order_id is not null),
        'customers', count(distinct customer_id)) from s),
    'cost', (select coalesce(sum(unit_cost * bq), 0) from it),
    'prev', (select jsonb_build_object('revenue', coalesce(sum(total), 0), 'invoices', count(*)) from sp),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', g::date, 'v', coalesce(x.v, 0), 'n', coalesce(x.n, 0)) order by g), '[]')
        from generate_series((since at time zone 'Asia/Riyadh')::date, (now() at time zone 'Asia/Riyadh')::date, '1 day') g
        left join (select (created_at at time zone 'Asia/Riyadh')::date dd, sum(total) v, count(*) n from s group by 1) x on x.dd = g::date),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('h', h, 'v', v, 'n', n) order by h), '[]') from
        (select extract(hour from created_at at time zone 'Asia/Riyadh')::int h, sum(total) v, count(*) n from s group by 1) x),
    'weekdays', (select coalesce(jsonb_agg(jsonb_build_object('w', w, 'v', v) order by w), '[]') from
        (select extract(dow from created_at at time zone 'Asia/Riyadh')::int w, sum(total) v from s group by 1) x),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'v', v) order by v desc), '[]') from
        (select coalesce(c.name, 'بدون قسم') name, sum(it.line_total) v from it join products p on p.id = it.product_id left join categories c on c.id = p.category_id group by 1) x),
    'top', (select coalesce(jsonb_agg(x order by x.v desc), '[]') from
        (select p.id, p.name, p.image_url, sum(it.bq) q, sum(it.line_total) v, sum(it.line_total / (1 + st.vat_rate / 100) - it.unit_cost * it.bq) profit
         from it join products p on p.id = it.product_id group by p.id order by 5 desc limit 10) x),
    'payments', (select coalesce(jsonb_object_agg(payment_method, v), '{}') from (select payment_method, sum(total) v from s group by 1) x),
    'orders', (select jsonb_build_object('total', count(*), 'delivered', count(*) filter (where status = 'delivered'),
        'cancelled', count(*) filter (where status = 'cancelled'), 'open', count(*) filter (where status not in ('delivered', 'cancelled')),
        'delivery', count(*) filter (where fulfillment = 'delivery'), 'pickup', count(*) filter (where fulfillment = 'pickup'),
        'online_paid', count(*) filter (where payment_status = 'paid')) from o),
    'coupons', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'uses', x.n, 'discount', x.v) order by x.n desc), '[]') from
        (select coupon_id, count(*) n, sum(discount) v from o where coupon_id is not null and status <> 'cancelled' group by 1) x join coupons c on c.id = x.coupon_id),
    'cust', (select jsonb_build_object('new', count(*) filter (where f >= since), 'returning', count(*) filter (where f < since)) from
        (select s.customer_id, (select min(created_at) from sales z where z.store_id = p_store and z.customer_id = s.customer_id) f
         from s where s.customer_id is not null group by s.customer_id) x),
    'input_vat', (select coalesce(sum(m.qty * b.unit_cost), 0) * st.vat_rate / 100 from stock_movements m join batches b on b.id = m.batch_id
        where m.store_id = p_store and m.type = 'receive' and m.created_at >= since),
    'stock', (select jsonb_build_object('value', coalesce(sum(b.qty * b.unit_cost), 0),
        'expiring', coalesce(sum(b.qty) filter (where b.expiry_date <= current_date + st.expiry_warn_days), 0)) from batches b where b.store_id = p_store and b.qty > 0),
    'low', (select count(*) from products p where p.store_id = p_store and p.active and p.min_qty > 0
        and coalesce((select sum(qty) from batches b where b.product_id = p.id), 0) <= p.min_qty)
  ) into r;
  return r;
end $$;

revoke all on function public.store_analytics(uuid, int) from public, anon;
revoke all on function public.transfer_stock(uuid, uuid, numeric) from public, anon;
grant execute on function public.store_analytics(uuid, int) to authenticated;
grant execute on function public.transfer_stock(uuid, uuid, numeric) to authenticated;
