
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
  }
}

function cleanText(value, field, maxLength = 100) {
  const result = String(value ?? '').trim();

  if (!result || result.length > maxLength) {
    throw new Error(`تحققي من حقل ${field}.`);
  }

  return result;
}

function validateEventDate(value) {
  const date = String(value ?? '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('أدخلي تاريخ المناسبة بصيغة YYYY-MM-DD.');
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('تاريخ المناسبة غير صحيح.');
  }

  return date;
}

function validateItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
    throw new Error('اختاري خدمة واحدة على الأقل.');
  }

  return items.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`بيانات الخدمة رقم ${index + 1} غير صحيحة.`);
    }

    const serviceId = String(
      item.service_id ?? item.serviceId ?? ''
    ).trim();

    const slotId = String(
      item.slot_id ?? item.slotId ?? ''
    ).trim();

    const quantity = Number(item.quantity ?? 1);

    if (!serviceId || !slotId) {
      throw new Error(
        `اختاري الخدمة والموعد للخدمة رقم ${index + 1}.`
      );
    }

    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 50
    ) {
      throw new Error(
        `الكمية للخدمة رقم ${index + 1} غير صحيحة.`
      );
    }

    // Never send client-provided prices or names.
    // The database retrieves the official price and name.
    return {
      service_id: serviceId,
      slot_id: slotId,
      quantity
    };
  });
}

export async function createBookingRequest({
  customerName,
  customerPhone,
  eventType,
  eventDate,
  city,
  neighborhood = '',
  guestCount,
  budget = null,
  notes = '',
  items = []
}) {
  requireDatabase();

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('سجّلي الدخول أولاً لإرسال طلب الحجز.');
  }

  // Customer identity and phone are read from the verified profile.
  // The database RPC also checks the profile independently.
  const cleanEventType = cleanText(eventType, 'نوع المناسبة');
  const cleanCity = cleanText(city, 'المدينة');
  const cleanDate = validateEventDate(eventDate);

  const guests = Number(guestCount);

  if (
    !Number.isSafeInteger(guests) ||
    guests < 1 ||
    guests > 100000
  ) {
    throw new Error('عدد الضيوف غير صحيح.');
  }

  const cleanNeighborhood = String(neighborhood ?? '').trim();
  const cleanNotes = String(notes ?? '').trim();

  if (cleanNeighborhood.length > 150) {
    throw new Error('اسم الحي طويل جداً.');
  }

  if (cleanNotes.length > 2000) {
    throw new Error('الملاحظات طويلة جداً.');
  }

  let cleanBudget = null;

  if (budget !== null && budget !== undefined && budget !== '') {
    cleanBudget = Number(budget);

    if (
      !Number.isFinite(cleanBudget) ||
      cleanBudget < 0 ||
      cleanBudget > 999999999
    ) {
      throw new Error('الميزانية المدخلة غير صحيحة.');
    }

    cleanBudget = Math.round(cleanBudget * 100) / 100;
  }

  const cleanItems = validateItems(items);

  const { data, error } = await supabase.rpc(
    'create_vilora_order',
    {
      p_event_type: cleanEventType,
      p_event_date: cleanDate,
      p_city: cleanCity,
      p_neighborhood: cleanNeighborhood || null,
      p_guest_count: guests,
      p_budget: cleanBudget,
      p_notes: cleanNotes || null,
      p_items: cleanItems
    }
  );

  if (error) {
    console.error('VILORA secure booking error:', error);

    throw new Error(
      'لم نتمكن من إرسال طلب الحجز. تأكدي من الخدمة والموعد وحاولي مرة أخرى.'
    );
  }

  if (!data?.success || !data?.order_id) {
    throw new Error('لم يتم تأكيد حفظ الطلب في النظام.');
  }

  return {
    success: true,
    id: data.order_id,
    status: data.status,
    subtotal: Number(data.subtotal),
    currency: data.currency || 'SAR',
    message: 'تم إرسال طلبك بنجاح وهو بانتظار المراجعة.',
    booking: {
      id: data.order_id,
      status: data.status,
      subtotal: Number(data.subtotal),
      currency: data.currency || 'SAR'
    }
  };
}
