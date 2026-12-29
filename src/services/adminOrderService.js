import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
}

async function requireAdmin() {
  requireDatabase();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData?.user) throw new Error('سجّلي الدخول أولاً.');

  // Database-owned authorization check. RLS and admin RPCs remain the final authority.
  const { data: isAdmin, error } = await supabase.rpc('is_vilora_admin');
  if (error || isAdmin !== true) throw new Error('هذه الخدمة مخصصة لإدارة VILORA فقط.');
  return authData.user;
}

export async function getAdminOverview() {
  await requireAdmin();

  const [providers, services, orders, activeOrders, customers] = await Promise.all([
    supabase
      .from('providers')
      .select('id, owner_id, business_name, city, status, documents, created_at')
      .in('status', ['pending', 'approved', 'rejected', 'suspended'])
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('services')
      .select('id, provider_id, name, category, description, base_price, city, is_published, is_demo, created_at')
      .eq('is_published', false)
      .eq('is_demo', false)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('orders')
      .select('id, customer_id, customer_name, customer_phone, event_type, event_date, city, neighborhood, guest_count, status, subtotal, deposit, hold_status, hold_started_at, hold_expires_at, receipt_received_at, review_deadline_at, transfer_at, created_at')
      .eq('status', 'pending_review')
      .order('created_at', { ascending: true })
      .limit(100),
    supabase
      .from('orders')
      .select('id, customer_name, event_type, event_date, city, status, subtotal, deposit, created_at')
      .in('status', ['confirmed', 'in_progress'])
      .order('event_date', { ascending: true })
      .limit(100),
    supabase
      .from('profiles')
      .select('id, full_name, phone, email, created_at')
      .eq('role', 'customer')
      .order('created_at', { ascending: false })
      .limit(200)
  ]);

  for (const result of [providers, services, orders, activeOrders, customers]) {
    if (result.error) {
      console.error('VILORA admin dashboard query:', result.error);
      throw new Error('تعذر تحميل بيانات لوحة الإدارة.');
    }
  }

  const activeOrderIds = (activeOrders.data || []).map(order => order.id);
  let payments = { data: [], error: null };
  if (activeOrderIds.length) {
    payments = await supabase
      .from('payments')
      .select('order_id, amount, payment_type, status, currency, gateway, gateway_reference, paid_at')
      .in('order_id', activeOrderIds)
      .limit(1000);
    if (payments.error) {
      console.error('VILORA admin payments query:', payments.error);
      throw new Error('تعذر تحميل دفعات الحجوزات النشطة.');
    }
  }

  const paidByOrder = new Map();
  for (const payment of payments.data || []) {
    if (payment.currency !== 'SAR' || !payment.gateway || !String(payment.gateway).trim()
      || !payment.gateway_reference || !String(payment.gateway_reference).trim() || !payment.paid_at) continue;

    const amount = Number(payment.amount) || 0;
    const delta = ['deposit', 'balance', 'full'].includes(payment.payment_type) && payment.status === 'paid'
      ? amount
      : payment.payment_type === 'refund' && ['paid', 'refunded'].includes(payment.status)
        ? -amount
        : 0;
    paidByOrder.set(payment.order_id, (paidByOrder.get(payment.order_id) || 0) + delta);
  }

  const enrichedActiveOrders = (activeOrders.data || []).map(order => {
    const netPaid = Math.max(0, Math.round((paidByOrder.get(order.id) || 0) * 100) / 100);
    return {
      ...order,
      verified_paid: netPaid,
      outstanding_balance: Math.max(0, Math.round((Number(order.subtotal) - netPaid) * 100) / 100)
    };
  });

  return {
    providers: providers.data || [],
    services: services.data || [],
    orders: orders.data || [],
    activeOrders: enrichedActiveOrders,
    customers: customers.data || []
  };
}

export async function setOrderDeposit(orderId, amount) {
  await requireAdmin();
  const numericAmount = Number(amount);
  if (!orderId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('أدخلي مبلغ عربون صحيحاً.');
  }

  const { data, error } = await supabase.rpc('set_vilora_order_deposit', {
    p_order_id: orderId,
    p_deposit: numericAmount
  });
  if (error) throw new Error('تعذر تحديد العربون وحجز السعة: ' + error.message);
  if (!data?.success || data?.hold_status !== 'awaiting_deposit') {
    throw new Error('لم يؤكد النظام بدء مهلة العربون.');
  }
  return data;
}

export async function reviewProvider(providerId, status) {
  await requireAdmin();
  if (!providerId) throw new Error('رقم مقدم الخدمة غير صالح.');
  if (!['approved', 'rejected', 'suspended'].includes(status)) {
    throw new Error('حالة الاعتماد غير صالحة.');
  }

  const { data, error } = await supabase.rpc('admin_review_provider', {
    p_provider_id: providerId,
    p_status: status
  });
  if (error) throw new Error('تعذر تحديث حالة مقدم الخدمة: ' + error.message);
  if (!data?.success) throw new Error('لم يؤكد النظام تحديث مقدم الخدمة.');
  return data;
}

export async function reviewService(serviceId, publish) {
  await requireAdmin();
  if (!serviceId) throw new Error('رقم الخدمة غير صالح.');

  const { data, error } = await supabase.rpc('admin_review_service', {
    p_service_id: serviceId,
    p_is_published: Boolean(publish)
  });
  if (error) throw new Error('تعذر تحديث نشر الخدمة: ' + error.message);
  if (!data?.success) throw new Error('لم يؤكد النظام تحديث الخدمة.');
  return data;
}

// Initial deposit: the DB RPC validates the 12-hour hold, 24-hour review window,
// exact deposit amount, receipt timing, unique bank reference and booking capacity.
export async function getDepositReceiptUrl(order) {
  await requireAdmin();
  if (!order?.id || !order?.customer_id) throw new Error('بيانات الحجز غير مكتملة.');

  const path = `${order.customer_id}/${order.id}/receipt`;
  const { data, error } = await supabase.storage
    .from('vilora-payment-receipts')
    .createSignedUrl(path, 600);

  if (error || !data?.signedUrl) {
    throw new Error('لم يتم العثور على صورة إيصال مرفوعة لهذا الحجز.');
  }
  return data.signedUrl;
}

export async function registerDepositReceipt({ orderId, receiptReceivedAt }) {
  await requireAdmin();
  if (!orderId) throw new Error('رقم الطلب غير صالح.');

  const timestamp = new Date(receiptReceivedAt);
  if (!receiptReceivedAt || Number.isNaN(timestamp.getTime())) {
    throw new Error('أدخلي تاريخ ووقت استلام الإيصال عبر واتساب.');
  }

  const { data, error } = await supabase.rpc('register_vilora_receipt', {
    p_order_id: orderId,
    p_receipt_received_at: timestamp.toISOString()
  });
  if (error) throw new Error('تعذر تسجيل استلام الإيصال: ' + error.message);
  if (!data?.success || data?.hold_status !== 'receipt_submitted') {
    throw new Error('لم يؤكد النظام تسجيل الإيصال.');
  }
  return data;
}

export async function verifyDepositTransfer({ orderId, amount, reference, transferAt }) {
  await requireAdmin();

  const numericAmount = Number(amount);
  if (!orderId) throw new Error('رقم الطلب غير صالح.');
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('مبلغ التحويل غير صحيح.');
  }
  const cleanReference = String(reference || '').trim();
  if (!cleanReference) throw new Error('أدخلي رقم مرجع التحويل البنكي.');

  const timestamp = new Date(transferAt);
  if (!transferAt || Number.isNaN(timestamp.getTime())) {
    throw new Error('أدخلي تاريخ ووقت التحويل بشكل صحيح.');
  }

  const { data, error } = await supabase.rpc('verify_vilora_bank_transfer', {
    p_order_id: orderId,
    p_amount: numericAmount,
    p_gateway_reference: cleanReference,
    p_transfer_at: timestamp.toISOString()
  });
  if (error) throw new Error('تعذر تأكيد التحويل: ' + error.message);
  if (!data?.success || data?.status !== 'confirmed') {
    throw new Error('لم يؤكد النظام الدفع والحجز.');
  }
  return data;
}

// Remaining balance is a separate operation and must never be confused with deposit verification.
export async function verifyBalanceTransfer({ orderId, amount, reference, transferAt }) {
  await requireAdmin();

  const numericAmount = Number(amount);
  if (!orderId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('تحققي من رقم الطلب ومبلغ التحويل.');
  }
  const cleanReference = String(reference || '').trim();
  if (!cleanReference) throw new Error('أدخلي رقم مرجع التحويل البنكي.');

  const timestamp = transferAt ? new Date(transferAt) : new Date();
  if (Number.isNaN(timestamp.getTime())) throw new Error('وقت التحويل غير صحيح.');

  const { data, error } = await supabase.rpc('verify_vilora_balance_transfer', {
    p_order_id: orderId,
    p_amount: numericAmount,
    p_gateway_reference: cleanReference,
    p_transfer_at: timestamp.toISOString()
  });
  if (error) throw new Error('تعذر تسجيل دفعة الرصيد: ' + error.message);
  if (!data?.success) throw new Error('لم يؤكد النظام تسجيل دفعة الرصيد.');
  return data;
}

export async function completeAdminOrder(orderId) {
  await requireAdmin();
  if (!orderId) throw new Error('رقم الطلب غير صالح.');

  const { data, error } = await supabase.rpc('complete_vilora_order', {
    p_order_id: orderId
  });
  if (error) throw new Error('تعذر إكمال الطلب: ' + error.message);
  if (!data?.success || data?.status !== 'completed') {
    throw new Error('لم يؤكد النظام إكمال الطلب.');
  }
  return data;
}
