
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير متصلة.');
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

function validateText(value, field, maxLength = 100) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`يرجى إدخال ${field}.`);
  }

  const clean = value.trim();

  if (clean.length > maxLength) {
    throw new Error(`${field} أطول من الحد المسموح.`);
  }

  return clean;
}

function validateBirthDate(value) {
  if (value === null || value === '') return null;

  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('تاريخ الميلاد يجب أن يكون بصيغة YYYY-MM-DD.');
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error('تاريخ الميلاد غير صحيح.');
  }

  const today = new Date();
  const todayString = [
    today.getUTCFullYear(),
    String(today.getUTCMonth() + 1).padStart(2, '0'),
    String(today.getUTCDate()).padStart(2, '0')
  ].join('-');

  if (value > todayString) {
    throw new Error('تاريخ الميلاد لا يمكن أن يكون في المستقبل.');
  }

  return value;
}

// Load customer profile.
export async function getMyProfile() {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('profiles')
    .select(`
      id,
      full_name,
      phone,
      date_of_birth,
      role,
      created_at,
      updated_at
    `)
    .eq('id', user.id)
    .single();

  if (error) {
    console.error('VILORA profile error:', error);
    throw new Error('تعذر تحميل الملف الشخصي.');
  }

  return data;
}

// Update customer profile.
export async function updateMyProfile({
  fullName,
  phone,
  dateOfBirth
}) {
  const user = await getCurrentUser();

  const updates = {};

  if (fullName !== undefined) {
    updates.full_name = validateText(
      fullName,
      'الاسم الكامل',
      120
    );
  }

  if (phone !== undefined) {
    const cleanPhone = validateText(phone, 'رقم الهاتف', 20);

    if (!/^[0-9+()\s-]{8,20}$/.test(cleanPhone)) {
      throw new Error('رقم الهاتف غير صحيح.');
    }

    updates.phone = cleanPhone;
  }

  if (dateOfBirth !== undefined) {
    updates.date_of_birth = validateBirthDate(dateOfBirth);
  }

  if (Object.keys(updates).length === 0) {
    throw new Error('لا توجد بيانات لتحديثها.');
  }

  updates.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', user.id)
    .select(`
      id,
      full_name,
      phone,
      date_of_birth,
      role,
      created_at,
      updated_at
    `)
    .single();

  if (error) {
    console.error('VILORA profile update error:', error);
    throw new Error('تعذر حفظ تعديلات الملف الشخصي.');
  }

  return data;
}

// Load communication preferences.
export async function getNotificationPreferences() {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('notification_preferences')
    .select(`
      in_app_enabled,
      push_enabled,
      whatsapp_enabled,
      birthday_greetings_enabled,
      occasion_reminders_enabled,
      in_app_marketing_consent,
      push_marketing_consent,
      whatsapp_marketing_consent,
      whatsapp_consent_at,
      whatsapp_consent_source
    `)
    .eq('user_id', user.id)
    .single();

  if (error) {
    console.error('VILORA preferences error:', error);
    throw new Error('تعذر تحميل تفضيلات الإشعارات.');
  }

  return data;
}

// Update communication preferences.
export async function updateNotificationPreferences(preferences) {
  const user = await getCurrentUser();

  const allowedFields = [
    'in_app_enabled',
    'push_enabled',
    'whatsapp_enabled',
    'birthday_greetings_enabled',
    'occasion_reminders_enabled',
    'in_app_marketing_consent',
    'push_marketing_consent',
    'whatsapp_marketing_consent'
  ];

  const updates = {};

  for (const field of allowedFields) {
    if (preferences[field] !== undefined) {
      if (typeof preferences[field] !== 'boolean') {
        throw new Error(`قيمة غير صحيحة للخيار: ${field}`);
      }

      updates[field] = preferences[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new Error('لم يتم تحديد أي إعداد للتحديث.');
  }

  if (updates.whatsapp_marketing_consent === true) {
    if (preferences.whatsappConsentConfirmed !== true) {
      throw new Error('يجب تأكيد موافقتك على رسائل واتساب التسويقية.');
    }

    updates.whatsapp_consent_at = new Date().toISOString();
    updates.whatsapp_consent_source = 'customer_app';
  }

  if (updates.whatsapp_marketing_consent === false) {
    updates.whatsapp_consent_at = null;
    updates.whatsapp_consent_source = null;
  }

  const { data, error } = await supabase
    .from('notification_preferences')
    .update(updates)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    console.error('VILORA preferences update error:', error);
    throw new Error('تعذر حفظ تفضيلات التواصل.');
  }

  return data;
}
