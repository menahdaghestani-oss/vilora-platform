
export const APP_CONFIG = {
  name: 'VILORA',
  fullName: 'VILORA Events',
  country: 'Saudi Arabia',
  launchRegion: 'Al-Qassim',

  language: 'ar',
  supportedLanguages: ['ar', 'en'],
  currency: 'SAR',
  currencySymbol: 'ر.س',

  supportPhone: '966549488214',
  bookingPhone: '966548572750',

  loyalty: {
    sarPerPoint: 15,
    eligibleOnly: true,
    completedOrdersOnly: true,
    paidOrdersOnly: true,
    excludeCancelled: true,
    excludeRefunded: true
  },

  booking: {
    initialStatus: 'pending_review',
    requireProviderApproval: true,
    requireAvailabilityCheck: true,
    requirePaymentConfirmation: true
  },

  platform: {
    android: true,
    ios: true,
    web: true,
    tablet: true
  },

  demoMode: true
};

export const WHATSAPP = {
  support: 'https://wa.me/966549488214',
  bookings: 'https://wa.me/966548572750'
};
