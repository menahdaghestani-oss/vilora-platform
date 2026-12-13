
// VILORA - Main service catalog
// These are service categories, not real provider listings.
// Real prices and availability will come from Supabase.

export const CATEGORIES = [
  'القاعات والاستراحات',
  'الديكور',
  'الورود',
  'البالونات',
  'الكيك والحلويات',
  'الضيافة',
  'التصوير',
  'التوزيعات',
  'الترفيه والفعاليات'
];

export const CITIES = [
  'بريدة',
  'عنيزة',
  'الرس',
  'البدائع',
  'البكيرية',
  'رياض الخبراء',
  'المذنب',
  'عيون الجواء',
  'غير ذلك'
];

export const EVENT_TYPES = [
  'زفاف',
  'ملكة',
  'خطوبة',
  'تخرج',
  'عيد ميلاد',
  'استقبال مولود',
  'حفلة عائلية',
  'مناسبة رسمية',
  'مناسبة أخرى'
];

export const SERVICES = [
  {
    id: 'hall',
    name: 'القاعات والاستراحات',
    category: 'القاعات والاستراحات',
    description: 'قاعات واستراحات للمناسبات والأفراح والتجمعات العائلية.',
    image: 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'decor',
    name: 'الديكور والمنصات',
    category: 'الديكور',
    description: 'تصميم المنصات والخلفيات وتنسيق الطاولات.',
    image: 'https://images.unsplash.com/photo-1507504031003-b417219a0bbb?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'flowers',
    name: 'تنسيق الورود',
    category: 'الورود',
    description: 'باقات الورود وتنسيق المداخل والطاولات.',
    image: 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'balloons',
    name: 'البالونات والخلفيات',
    category: 'البالونات',
    description: 'أركان التصوير وخلفيات البالونات والتنسيقات.',
    image: 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'cake',
    name: 'الكيك والحلويات',
    category: 'الكيك والحلويات',
    description: 'كيك المناسبات والحلويات والضيافة الحلوة.',
    image: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'hospitality',
    name: 'الضيافة والقهوة',
    category: 'الضيافة',
    description: 'القهوة والمشروبات والبوفيهات وخدمات الضيافة.',
    image: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'photography',
    name: 'تصوير المناسبات',
    category: 'التصوير',
    description: 'التصوير الفوتوغرافي وتوثيق اللحظات.',
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'gifts',
    name: 'التوزيعات والهدايا',
    category: 'التوزيعات',
    description: 'توزيعات المناسبات والهدايا والتغليف المخصص.',
    image: 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?w=1000',
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  },
  {
    id: 'entertainment',
    name: 'الترفيه والفعاليات',
    category: 'الترفيه والفعاليات',
    description: 'الأنشطة والفقرات الترفيهية وتجهيز الفعاليات.',
    image: null,
    price: null,
    city: null,
    providerId: null,
    isDemo: true,
    isPublished: false,
    bookingEnabled: false
  }
];

// Find a category's services
export function getServicesByCategory(category) {
  return SERVICES.filter(service => service.category === category);
}

// Find a service by its ID
export function getServiceById(id) {
  return SERVICES.find(service => service.id === id) || null;
}

// Search the catalog
export function searchServices(query) {
  const term = String(query || '').trim().toLowerCase();

  if (!term) return SERVICES;

  return SERVICES.filter(service =>
    `${service.name} ${service.category} ${service.description}`
      .toLowerCase()
      .includes(term)
  );
}
