
import { supabase } from '../lib/supabase';

function requireDatabase() {
  if (!supabase) {
    throw new Error('قاعدة بيانات VILORA غير مربوطة حالياً.');
  }
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// جلب مقدمي الخدمات المعتمدين
export async function getApprovedProviders({ city = '' } = {}) {
  requireDatabase();

  let query = supabase
    .from('providers')
    .select('id, business_name, city, status, created_at')
    .eq('status', 'approved')
    .order('business_name', { ascending: true });

  const selectedCity = cleanText(city);

  if (selectedCity) {
    query = query.eq('city', selectedCity);
  }

  const { data, error } = await query;

  if (error) {
    console.error('VILORA providers error:', error);
    throw new Error('تعذر تحميل مقدمي الخدمات حالياً.');
  }

  return data || [];
}

// جلب تفاصيل مقدم الخدمة وخدماته المنشورة
export async function getProviderDetails(providerId) {
  requireDatabase();

  const id = cleanText(providerId);

  if (!id) {
    throw new Error('رقم مقدم الخدمة غير صالح.');
  }

  const { data, error } = await supabase
    .from('providers')
    .select(`
      id,
      business_name,
      city,
      status,
      created_at,
      services (
        id,
        name,
        category,
        description,
        base_price,
        city,
        is_published,
        is_demo
      )
    `)
    .eq('id', id)
    .eq('status', 'approved')
    .maybeSingle();

  if (error) {
    console.error('VILORA provider details error:', error);
    throw new Error('تعذر تحميل بيانات مقدم الخدمة.');
  }

  if (!data) {
    throw new Error('مقدم الخدمة غير متاح حالياً.');
  }

  return {
    ...data,
    services: (data.services || []).filter(
      service =>
        service.is_published === true &&
        service.is_demo === false
    )
  };
}

// تقديم طلب انضمام كمقدم خدمة
export async function applyAsProvider({
  businessName,
  city,
  documents = []
} = {}) {
  requireDatabase();

  const name = cleanText(businessName);
  const providerCity = cleanText(city);

  if (!name || !providerCity) {
    throw new Error('يرجى إدخال اسم النشاط والمدينة.');
  }

  if (!Array.isArray(documents)) {
    throw new Error('صيغة المستندات غير صحيحة.');
  }

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('سجلي الدخول أولاً.');
  }

  const { data: existing, error: existingError } =
    await supabase
      .from('providers')
      .select('id, status')
      .eq('owner_id', user.id)
      .maybeSingle();

  if (existingError) {
    console.error('VILORA provider lookup:', existingError);
    throw new Error('تعذر التحقق من وجود طلب سابق.');
  }

  if (existing) {
    throw new Error('يوجد بالفعل حساب أو طلب مقدم خدمة مرتبط بحسابك.');
  }

  const { data, error } = await supabase
    .from('providers')
    .insert({
      owner_id: user.id,
      business_name: name,
      city: providerCity,
      documents,
      status: 'pending'
    })
    .select(`
      id,
      business_name,
      city,
      status,
      created_at
    `)
    .single();

  if (error) {
    console.error('VILORA application error:', error);
    throw new Error('تعذر إرسال طلب الانضمام.');
  }

  return {
    ...data,
    message: 'تم إرسال طلب الانضمام بانتظار مراجعة الإدارة.'
  };
}

// جلب حساب مقدم الخدمة الخاص بالمستخدم
export async function getMyProviderAccount() {
  requireDatabase();

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('سجلي الدخول أولاً.');
  }

  const { data, error } = await supabase
    .from('providers')
    .select(`
      id,
      owner_id,
      business_name,
      city,
      status,
      documents,
      approved_at,
      created_at
    `)
    .eq('owner_id', user.id)
    .maybeSingle();

  if (error) {
    console.error('VILORA account error:', error);
    throw new Error('تعذر تحميل حساب مقدم الخدمة.');
  }

  return data || null;
}
