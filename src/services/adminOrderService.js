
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

import { supabase } from '../lib/supabase';

async function requireAdmin() {
  if (!supabase) throw new Error('قاعدة بيانات VILORA غير مربوطة.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('سجّلي الدخول أولاً.');
  const { data: profile, error } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (error || profile?.role !== 'admin') throw new Error('هذه الصفحة مخصصة لإدارة VILORA.');
  return user;
}

export async function getAdminOverview() {
  await requireAdmin();
  const [providers, services, orders] = await Promise.all([
    supabase.from('providers').select('id, owner_id, business_name, city, status, documents, created_at').in('status', ['pending', 'approved', 'rejected', 'suspended']).order('created_at', { ascending: false }).limit(100),
    supabase.from('services').select('id, provider_id, name, category, description, base_price, city, is_published, is_demo, created_at').eq('is_published', false).eq('is_demo', false).order('created_at', { ascending: false }).limit(100),
    supabase.from('orders').select('id, customer_name, customer_phone, event_type, event_date, city, neighborhood, guest_count, status, subtotal, deposit, hold_status, receipt_received_at, review_deadline_at, transfer_at, created_at').eq('status', 'pending_review').order('created_at', { ascending: true }).limit(100)
  ]);
  for (const result of [providers, services, orders]) if (result.error) {
    console.error('VILORA admin dashboard query:', result.error);
    throw new Error('تعذر تحميل بيانات لوحة الإدارة.');
  }
  return {
    providers: providers.data || [],
    services: services.data || [],
    orders: orders.data || []
  };
}

export async function reviewProvider(providerId, status) {
  await requireAdmin();
  if (!['approved', 'rejected', 'suspended'].includes(status)) throw new Error('حالة الاعتماد غير صالحة.');
  const { data, error } = await supabase.rpc('admin_review_provider', { p_provider_id: providerId, p_status: status });
  if (error) throw new Error('تعذر تحديث حالة مقدم الخدمة: ' + error.message);
  if (!data?.success) throw new Error('لم يؤكد النظام تحديث مقدم الخدمة.');
  return data;
}

export async function reviewService(serviceId, publish) {
  await requireAdmin();
  const { data, error } = await supabase.rpc('admin_review_service', { p_service_id: serviceId, p_is_published: Boolean(publish) });
  if (error) throw new Error('تعذر تحديث نشر الخدمة: ' + error.message);
  if (!data?.success) throw new Error('لم يؤكد النظام تحديث الخدمة.');
  return data;
}

export async function verifyDepositTransfer({ orderId, amount, reference, transferAt }) {
  await requireAdmin();
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) throw new Error('أدخلي مبلغ التحويل الصحيح.');
  if (!String(reference || '').trim()) throw new Error('أدخلي رقم مرجع التحويل البنكي.');
  const timestamp = new Date(transferAt);
  if (!transferAt || Number.isNaN(timestamp.getTime())) throw new Error('أدخلي تاريخ ووقت التحويل بشكل صحيح.');
  const { data, error } = await supabase.rpc('verify_vilora_bank_transfer', {
    p_order_id: orderId,
    p_amount: numericAmount,
    p_gateway_reference: String(reference).trim(),
    p_transfer_at: timestamp.toISOString()
  });
  if (error) throw new Error('تعذر تأكيد التحويل: ' + error.message);
  if (!data?.success || data?.status !== 'confirmed') throw new Error('لم يؤكد النظام الدفع والحجز.');
  return data;
}
