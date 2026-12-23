-- تقوية الأمان (قائمة الفحص قبل الإطلاق)
-- 3) أقل صلاحيات: الزائر المجهول لا يلمس الجداول مباشرة (المتجر يعمل عبر دوال محددة)
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- دوال داخلية لا يحتاجها أحد عبر الواجهة
revoke execute on function public._order_rules() from public, anon, authenticated;
revoke execute on function public._effective_price(uuid) from public, anon, authenticated;
revoke execute on function public.seed_demo_data(uuid) from public, anon, authenticated;
revoke execute on function public.shop_catalog(text) from public, anon, authenticated;
revoke execute on function public.shop_products(text) from public, anon, authenticated;

-- 10) search_path ثابت لكل الدوال
alter function public._coupon_amount set search_path = public;
alter function public._demo_catalog set search_path = public;
alter function public._demo_catalog_v2 set search_path = public;
alter function public._demo_catalog_v3 set search_path = public;

-- suspended_users: قراءة لمدير المنصة فقط (صريحة)
drop policy if exists suspended_admin_read on public.suspended_users;
create policy suspended_admin_read on public.suspended_users for select to authenticated using (public.is_platform_admin());

-- 8) سجل الأحداث الأمنية + 12) تحديد المعدل
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null, actor uuid, key text, detail jsonb
);
alter table public.security_events enable row level security;
revoke all on public.security_events from anon, authenticated;
create policy security_events_admin on public.security_events for select to authenticated using (public.is_platform_admin());
grant select on public.security_events to authenticated;
create index if not exists security_events_key_at on public.security_events(key, at);

create or replace function public._rate_ok(p_key text, p_max int, p_window interval)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from security_events where key = p_key and kind = 'hit' and at > now() - p_window;
  if n >= p_max then
    insert into security_events(kind, actor, key, detail) values ('rate_limited', auth.uid(), p_key, jsonb_build_object('max', p_max, 'window', p_window::text));
    return false;
  end if;
  insert into security_events(kind, actor, key) values ('hit', auth.uid(), p_key);
  return true;
end $$;
revoke execute on function public._rate_ok(text, int, interval) from public, anon, authenticated;

-- تنظيف السجلات القديمة لعدّاد المعدل
create or replace function public._security_gc() returns void language sql security definer set search_path = public as
$$ delete from security_events where kind = 'hit' and at < now() - interval '1 day'; $$;
revoke execute on function public._security_gc() from public, anon, authenticated;

-- محاولات القسائم: حد لكل مستخدم/متجر لمنع التخمين
create or replace function public.check_coupon(p_slug text, p_code text, p_subtotal numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; c coupons%rowtype; v_cust uuid;
begin
  if length(coalesce(p_code, '')) > 40 then return jsonb_build_object('ok', false, 'msg', 'رمز غير صالح'); end if;
  if not _rate_ok('coupon:' || coalesce(auth.uid()::text, 'anon') || ':' || lower(coalesce(p_slug, '')), case when auth.uid() is null then 60 else 15 end, interval '10 minutes') then
    return jsonb_build_object('ok', false, 'msg', 'محاولات كثيرة، حاول لاحقًا');
  end if;
  select * into s from stores where slug = lower(p_slug) and is_active;
  if s.id is null then return jsonb_build_object('ok', false, 'msg', 'المتجر غير موجود'); end if;
  if auth.uid() is not null then select id into v_cust from customers where store_id = s.id and user_id = auth.uid(); end if;
  begin
    c := _coupon_find(s.id, p_code, coalesce(p_subtotal, 0), v_cust);
  exception when others then
    insert into security_events(kind, actor, key, detail) values ('coupon_fail', auth.uid(), 'coupon:' || s.id, jsonb_build_object('code', left(p_code, 40)));
    return jsonb_build_object('ok', false, 'msg', sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'code', c.code, 'title', c.title, 'discount', _coupon_amount(c, coalesce(p_subtotal, 0)));
end $$;

-- 19) السعر من الخادم دائمًا: تجاوز السعر في الكاشير للمالك/المدير فقط، ولا أسعار سالبة
create or replace function public._sale_core(p_store uuid, p_items jsonb, p_payment text, p_customer uuid, p_fee numeric, p_order uuid, p_discount numeric DEFAULT 0)
 returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_sale uuid; it jsonb; v_prod products%rowtype; v_pack product_packs%rowtype; v_need numeric; v_take numeric; b record; v_price numeric; v_list numeric;
  v_q numeric; v_units numeric; v_name text;
  v_total numeric := 0; v_rate numeric; v_cost_sum numeric; v_cogs numeric := 0; v_sub numeric; v_vat numeric;
  v_fee_sub numeric; v_fee_vat numeric; v_no bigint; v_disc numeric := 0;
  v_can_override boolean := p_order is not null or has_store_role(p_store, '{owner,manager}');
begin
  if jsonb_array_length(p_items) = 0 then raise exception 'الفاتورة فارغة'; end if;
  if jsonb_array_length(p_items) > 300 then raise exception 'عدد البنود كبير جدًا'; end if;
  if coalesce(p_fee, 0) < 0 then raise exception 'رسوم غير صالحة'; end if;
  select vat_rate into v_rate from stores where id = p_store;
  insert into sales(store_id, subtotal, vat, total, payment_method, customer_id, order_id)
    values (p_store, 0, 0, 0, p_payment, p_customer, p_order) returning id, number into v_sale, v_no;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from products where id = (it->>'product_id')::uuid and store_id = p_store;
    if v_prod.id is null then raise exception 'منتج غير صالح'; end if;
    v_q := (it->>'qty')::numeric;
    if v_q is null or v_q <= 0 or v_q > 100000 then raise exception 'كمية غير صالحة'; end if;
    v_pack := null; v_units := 1; v_name := v_prod.name;
    if nullif(it->>'pack_id','') is not null then
      select * into v_pack from product_packs where id = (it->>'pack_id')::uuid and product_id = v_prod.id;
      if v_pack.id is null then raise exception 'عبوة غير صالحة'; end if;
      v_units := v_pack.units; v_name := v_prod.name || ' · ' || v_pack.name;
    end if;
    v_list := case when v_pack.id is not null then _pack_price(v_pack.id) else _effective_price(v_prod.id) end;
    v_price := v_list;
    if it ? 'unit_price' and (it->>'unit_price') is not null and (it->>'unit_price')::numeric <> v_list then
      if not v_can_override then
        insert into security_events(kind, actor, key, detail) values ('price_tamper', auth.uid(), 'sale:' || p_store, jsonb_build_object('product', v_prod.id, 'sent', it->>'unit_price', 'list', v_list));
        raise exception 'لا يمكن تعديل السعر إلا للمالك أو المدير';
      end if;
      v_price := (it->>'unit_price')::numeric;
      if v_price < 0 then raise exception 'سعر غير صالح'; end if;
    end if;
    v_need := v_q * v_units; v_cost_sum := 0;
    for b in select id, qty, unit_cost from batches
      where product_id = v_prod.id and qty > 0 and (expiry_date is null or expiry_date >= current_date)
      order by expiry_date nulls last, received_at for update loop
      exit when v_need <= 0;
      v_take := least(b.qty, v_need);
      update batches set qty = qty - v_take where id = b.id;
      insert into stock_movements(store_id, product_id, batch_id, type, qty, ref) values (p_store, v_prod.id, b.id, 'sale', -v_take, v_sale::text);
      v_cost_sum := v_cost_sum + v_take * b.unit_cost;
      v_need := v_need - v_take;
    end loop;
    if v_need > 0 then raise exception 'الكمية غير متوفرة من %', v_name; end if;
    insert into sale_items(sale_id, product_id, name, qty, unit_price, unit_cost, line_total, pack_id, base_qty)
      values (v_sale, v_prod.id, v_name, v_q, v_price, round(v_cost_sum / v_q, 2), round(v_price * v_q, 2), v_pack.id, v_q * v_units);
    v_total := v_total + round(v_price * v_q, 2);
    v_cogs := v_cogs + v_cost_sum;
  end loop;
  v_disc := least(greatest(coalesce(p_discount, 0), 0), v_total); v_total := v_total - v_disc; v_sub := round(v_total / (1 + v_rate/100), 2); v_vat := v_total - v_sub;
  v_fee_sub := round(coalesce(p_fee,0) / (1 + v_rate/100), 2); v_fee_vat := coalesce(p_fee,0) - v_fee_sub;
  update sales set total = v_total + coalesce(p_fee,0), vat = v_vat + v_fee_vat, subtotal = v_sub + v_fee_sub, delivery_fee = coalesce(p_fee,0), discount = v_disc
    where id = v_sale;
  perform _post(p_store, case when p_order is null then 'فاتورة مبيعات رقم ' else 'طلب أونلاين · فاتورة رقم ' end || v_no, 'sale', v_sale::text, jsonb_build_array(
    jsonb_build_object('code', _pay_acc(p_payment), 'debit', v_total + coalesce(p_fee,0), 'customer_id', case when p_payment = 'credit' then p_customer end),
    jsonb_build_object('code','4100','credit', v_sub),
    jsonb_build_object('code','4200','credit', v_fee_sub),
    jsonb_build_object('code','2200','credit', v_vat + v_fee_vat),
    jsonb_build_object('code','5100','debit', round(v_cogs, 2)),
    jsonb_build_object('code','1300','credit', round(v_cogs, 2))));
  return v_sale;
end $function$;
revoke execute on function public._sale_core(uuid, jsonb, text, uuid, numeric, uuid, numeric) from public, anon, authenticated;

-- 12) حد للطلبات: ١٠ طلبات لكل عميل خلال ١٠ دقائق (الموظفون مستثنون)
create or replace function public._order_rate() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not has_store_role(new.store_id, '{owner,manager,cashier,stock,driver}')
     and not _rate_ok('order:' || auth.uid(), 10, interval '10 minutes') then
    raise exception 'طلبات كثيرة خلال وقت قصير، حاول بعد قليل';
  end if;
  perform _security_gc();
  return new;
end $$;
revoke execute on function public._order_rate() from public, anon, authenticated;
drop trigger if exists orders_rate on public.orders;
create trigger orders_rate before insert on public.orders for each row execute function public._order_rate();
