
import { supabase } from '../lib/supabase';

function ensureDatabase() {
  if (!supabase) {
    throw new Error(
      'قاعدة بيانات VILORA غير مربوطة حالياً.'
    );
  }
}

export async function getPublishedServices({
  category = '',
  city = '',
  search = ''
} = {}) {
  ensureDatabase();

  let query = supabase
    .from('services')
    .select(`
      id,
      provider_id,
      name,
      category,
      description,
      base_price,
      city,
      pricing_rules,
      providers (
        business_name,
        city,
        status
      )
    `)
    .eq('is_published', true)
    .eq('is_demo', false)
    .order('created_at', { ascending: false });

  if (category.trim()) {
    query = query.eq('category', category.trim());
  }

  if (city.trim()) {
    query = query.eq('city', city.trim());
  }

  if (search.trim()) {
    const term = search.trim().replace(/[%_]/g, '');
    query = query.ilike('name', `%${term}%`);
  }

  const { data, error } = await query;

  if (error) {
    console.error('VILORA catalog error:', error);
    throw new Error('تعذر تحميل الخدمات حالياً.');
  }

  return (data || []).filter(
    service =>
      service.providers &&
      service.providers.status === 'approved'
  );
}

export async function getServiceDetails(serviceId) {
  ensureDatabase();

  if (!serviceId) {
    throw new Error('رقم الخدمة غير صالح.');
  }

  const { data, error } = await supabase
    .from('services')
    .select(`
      id,
      provider_id,
      name,
      category,
      description,
      base_price,
      city,
      pricing_rules,
      providers (
        business_name,
        city,
        status
      )
    `)
    .eq('id', serviceId)
    .eq('is_published', true)
    .eq('is_demo', false)
    .single();

  if (error || !data || data.providers?.status !== 'approved') {
    throw new Error('الخدمة غير متاحة حالياً.');
  }

  return data;
}

export async function getServiceCategories() {
  const services = await getPublishedServices();

  return [
    ...new Set(
      services
        .map(service => service.category)
        .filter(Boolean)
    )
  ];
}
