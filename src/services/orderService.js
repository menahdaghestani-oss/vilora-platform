
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
  }
}

async function getCurrentUser() {
  requireDatabase();

  const { data, error } = await supabase.auth.getUser();

  if (error || !data?.user) {
    throw new Error('يجب تسجيل الدخول أولاً.');
  }

  return data.user;
}

function validateId(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('رقم الطلب غير صالح.');
  }

  return id.trim();
}

// جلب جميع طلبات العميل
export async function getMyOrders({ status = null } = {}) {
  const user = await getCurrentUser();

  let query = supabase
    .from('orders')
    .select(`
      id,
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
      hold_status,
      hold_started_at,
      hold_expires_at,
      receipt_received_at,
      review_deadline_at,
      transfer_at,
      verified_at
    `)
    .eq('customer_id', user.id)
    .order('created_at', { ascending: false });

  if (status !== null) {
    const allowedStatuses = [
      'new',
      'pending_review',
      'confirmed',
      'in_progress',
      'completed',
      'cancelled'
    ];

    if (!allowedStatuses.includes(status)) {
      throw new Error('حالة الطلب غير صحيحة.');
    }

    query = query.eq('status', status);
  }

  const { data, error } = await query;

  if (error) {
    console.error('VILORA orders error:', error);
    throw new Error('تعذر تحميل طلباتك حالياً.');
  }

  return data || [];
}

// جلب تفاصيل طلب واحد مع الخدمات المرتبطة به
export async function getMyOrderDetails(orderId) {
  const user = await getCurrentUser();
  const id = validateId(orderId);

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(`
      id,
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
    .eq('customer_id', user.id)
    .maybeSingle();

  if (orderError) {
    console.error('VILORA order details error:', orderError);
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
    console.error('VILORA order items error:', itemsError);
    throw new Error('تعذر تحميل خدمات الطلب.');
  }

  return {
    ...order,
    items: items || []
  };
}


// Upload a private bank-transfer receipt to the customer's own active booking.
export async function uploadPaymentReceipt(orderId, asset) {
  const user = await getCurrentUser();
  const id = validateId(orderId);

  if (!asset?.uri) throw new Error('لم يتم اختيار صورة الإيصال.');
  const mimeType = String(asset.mimeType || 'image/jpeg').toLowerCase();
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
  if (!allowedTypes.includes(mimeType)) {
    throw new Error('الصيغ المدعومة حالياً: JPG وPNG وWEBP وHEIC.');
  }
  if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
    throw new Error('حجم الإيصال أكبر من 5 ميغابايت.');
  }

  const response = await fetch(asset.uri);
  if (!response.ok) throw new Error('تعذر قراءة الصورة من الجهاز.');
  const fileData = await response.arrayBuffer();
  if (fileData.byteLength > 5 * 1024 * 1024) {
    throw new Error('حجم الإيصال أكبر من 5 ميغابايت.');
  }

  const path = `${user.id}/${id}/receipt`;
  const bucket = supabase.storage.from('vilora-payment-receipts');

  // Remove a previous image only while the booking is still awaiting its receipt.
  const { error: removeError } = await bucket.remove([path]);
  if (removeError) {
    console.error('VILORA previous receipt removal:', removeError);
    throw new Error('تعذر استبدال الإيصال السابق. حاولي مرة أخرى.');
  }

  const { data, error } = await bucket.upload(path, fileData, {
    contentType: mimeType,
    cacheControl: '3600',
    upsert: false
  });
  if (error) {
    console.error('VILORA receipt upload:', error);
    throw new Error('تعذر رفع الإيصال. تأكدي أن مهلة العربون لم تنتهِ.');
  }

  const { data: submission, error: submissionError } = await supabase.rpc('submit_vilora_receipt', {
    p_order_id: id
  });
  if (submissionError || !submission?.success || submission?.hold_status !== 'receipt_submitted') {
    console.error('VILORA receipt submission:', submissionError);
    throw new Error('تم رفع الصورة لكن تعذر تسجيل استلام الإيصال. تواصلي مع الإدارة قبل انتهاء مهلة العربون.');
  }

  return { path: data.path, submission };
}

// Customer cancellation is processed by the database transaction.
// The RPC enforces ownership, allowed statuses, audit logging and no-refund rules.
export async function cancelMyOrder(orderId, reason = '') {
  const user = await getCurrentUser();
  const id = validateId(orderId);
  const cleanReason = String(reason ?? '').trim().slice(0, 500);

  const { data, error } = await supabase.rpc('cancel_vilora_booking', {
    p_order_id: id,
    p_reason: cleanReason || null
  });

  if (error) {
    console.error('VILORA cancellation error:', error);
    throw new Error('تعذر إلغاء الطلب. قد تكون حالته لا تسمح بالإلغاء.');
  }

  if (!data?.success || data?.status !== 'cancelled') {
    throw new Error('لم يؤكد النظام إلغاء الطلب.');
  }

  return data;
}
