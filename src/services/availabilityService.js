
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
  }
}

function validateId(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('رقم الخدمة أو الموعد غير صالح.');
  }

  return id.trim();
}

// جلب المواعيد المفتوحة لخدمة معينة
export async function getAvailableSlots({
  serviceId,
  fromDate = new Date().toISOString(),
  toDate = null
} = {}) {
  requireDatabase();

  const id = validateId(serviceId);

  const from = new Date(fromDate);

  if (Number.isNaN(from.getTime())) {
    throw new Error('تاريخ البداية غير صالح.');
  }

  let query = supabase
    .from('service_slots')
    .select(`
      id,
      service_id,
      starts_at,
      ends_at,
      capacity,
      reserved_count,
      status
    `)
    .eq('service_id', id)
    .eq('status', 'open')
    .gte('starts_at', from.toISOString())
    .order('starts_at', { ascending: true });

  if (toDate) {
    const to = new Date(toDate);

    if (Number.isNaN(to.getTime()) || to <= from) {
      throw new Error('تاريخ النهاية غير صالح.');
    }

    query = query.lte('starts_at', to.toISOString());
  }

  const { data, error } = await query;

  if (error) {
    console.error('VILORA slots error:', error);
    throw new Error('تعذر تحميل المواعيد المتاحة.');
  }

  return (data || []).filter(
    slot => slot.reserved_count < slot.capacity
  );
}

// إضافة موعد جديد لمقدم الخدمة
export async function createServiceSlot({
  serviceId,
  startsAt,
  endsAt,
  capacity = 1
} = {}) {
  requireDatabase();

  const id = validateId(serviceId);
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const slotCapacity = Number(capacity);

  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    end <= start
  ) {
    throw new Error('تحققي من وقت بداية الموعد ونهايته.');
  }

  if (
    !Number.isSafeInteger(slotCapacity) ||
    slotCapacity < 1
  ) {
    throw new Error('سعة الموعد يجب أن تكون رقماً صحيحاً أكبر من صفر.');
  }

  if (start <= new Date()) {
    throw new Error('لا يمكن إضافة موعد في الماضي.');
  }

  const { data, error } = await supabase
    .from('service_slots')
    .insert({
      service_id: id,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      capacity: slotCapacity,
      reserved_count: 0,
      status: 'open'
    })
    .select(`
      id,
      service_id,
      starts_at,
      ends_at,
      capacity,
      reserved_count,
      status
    `)
    .single();

  if (error) {
    console.error('VILORA create slot error:', error);
    throw new Error(
      'تعذر إضافة الموعد. تحققي من صلاحيات الحساب وعدم تكرار الموعد.'
    );
  }

  return data;
}

// فتح أو إغلاق موعد موجود
export async function updateSlotStatus({
  slotId,
  status
} = {}) {
  requireDatabase();

  const id = validateId(slotId);

  if (!['open', 'closed'].includes(status)) {
    throw new Error('حالة الموعد غير صحيحة.');
  }

  const { data, error } = await supabase
    .from('service_slots')
    .update({ status })
    .eq('id', id)
    .select(`
      id,
      service_id,
      starts_at,
      ends_at,
      capacity,
      reserved_count,
      status
    `)
    .maybeSingle();

  if (error) {
    console.error('VILORA update slot error:', error);
    throw new Error('تعذر تحديث حالة الموعد.');
  }

  if (!data) {
    throw new Error('لم يتم العثور على الموعد أو لا تملكين صلاحية تعديله.');
  }

  return data;
}
