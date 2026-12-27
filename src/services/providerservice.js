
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


// Services owned by the signed-in provider. RLS is the authority for ownership.
export async function getMyProviderServices() {
  requireDatabase();
  const account = await getMyProviderAccount();
  if (!account) return [];

  const { data, error } = await supabase
    .from('services')
    .select('id, provider_id, name, category, description, base_price, city, is_published, is_demo, created_at')
    .eq('provider_id', account.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('VILORA provider services error:', error);
    throw new Error('تعذر تحميل خدمات نشاطك.');
  }
  return data || [];
}

// New listings remain unpublished until the VILORA team reviews them.
export async function createProviderService({
  name,
  category,
  description = '',
  basePrice,
  city
} = {}) {
  requireDatabase();
  const account = await getMyProviderAccount();
  if (!account || account.status !== 'approved') {
    throw new Error('يجب اعتماد حساب مقدم الخدمة قبل إضافة الخدمات.');
  }

  const cleanName = cleanText(name);
  const cleanCategory = cleanText(category);
  const cleanCity = cleanText(city || account.city);
  const cleanDescription = String(description ?? '').trim();
  const price = Number(basePrice);

  if (!cleanName || cleanName.length > 120 || !cleanCategory || cleanCategory.length > 80 || !cleanCity || cleanCity.length > 100) {
    throw new Error('تحققي من اسم الخدمة والتصنيف والمدينة.');
  }
  if (cleanDescription.length > 2000) {
    throw new Error('وصف الخدمة طويل جداً.');
  }
  if (!Number.isFinite(price) || price < 0 || price > 999999999) {
    throw new Error('أدخلي سعراً أساسياً صحيحاً.');
  }

  const { data, error } = await supabase
    .from('services')
    .insert({
      provider_id: account.id,
      name: cleanName,
      category: cleanCategory,
      description: cleanDescription || null,
      base_price: Math.round(price * 100) / 100,
      city: cleanCity,
      is_published: false,
      is_demo: false
    })
    .select('id, provider_id, name, category, description, base_price, city, is_published, is_demo, created_at')
    .single();

  if (error) {
    console.error('VILORA create provider service error:', error);
    throw new Error('تعذر إضافة الخدمة. تأكدي من اعتماد حسابك.');
  }
  return data;
}
