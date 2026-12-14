
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
  }
}

async function requireAdmin() {
  requireDatabase();

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('سجّلي الدخول أولاً.');
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (error || profile?.role !== 'admin') {
    throw new Error('هذه الخدمة مخصصة لإدارة VILORA فقط.');
  }

  return user;
}

// جلب الطلبات التي تنتظر مراجعة الإدارة.
export async function getAdminPendingOrders() {
  await requireAdmin();

  const { data, error } = await supabase
    .from('orders')
    .select(`
      id,
      customer_id,
      customer_name,
      customer_phone,
      event_type,
      event_date,
      city,
      neighborhood,
      guest_count,
      budget,
      status,
      subtotal,
      deposit,
      notes,
      created_at,
      reviewed_at
    `)
    .eq('status', 'pending_review')
    .order('created_at', { ascending: true });

  if (error) {
    console.error('VILORA admin orders error:', error);
    throw new Error('تعذر تحميل الطلبات حالياً.');
  }

  return data || [];
}

// جلب تفاصيل طلب محدد مع الخدمات المرتبطة به.
export async function getAdminOrderDetails(orderId) {
  await requireAdmin();

  const id = String(orderId ?? '').trim();

  if (!id) {
    throw new Error('رقم الطلب غير صالح.');
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(`
      id,
      customer_id,
      customer_name,
      customer_phone,
      event_type,
      event_date,
      city,
      neighborhood,
      guest_count,
      budget,
      status,
      subtotal,
      deposit,
      notes,
      created_at,
      confirmed_at,
      reviewed_at,
      cancellation_reason
    `)
    .eq('id', id)
    .maybeSingle();

  if (orderError) {
    console.error('VILORA admin order details error:', orderError);
    throw new Error('تعذر تحميل تفاصيل الطلب.');
  }

  if (!order) {
    throw new Error('لم يتم العثور على الطلب.');
  }

  const { data: items, error: itemsError } = await supabase
    .from('order_items')
    .select(`
      id,
      service_id,
      service_name_snapshot,
      quantity,
      unit_price,
      options_snapshot,
      slot_id,
      created_at
    `)
    .eq('order_id', id)
    .order('created_at', { ascending: true });

  if (itemsError) {
    console.error('VILORA admin order items error:', itemsError);
    throw new Error('تعذر تحميل خدمات الطلب.');
  }

  return {
    ...order,
    items: items || []
  };
}
