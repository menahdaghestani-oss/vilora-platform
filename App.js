
import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
  Alert,
  KeyboardAvoidingView,
  Platform
} from 'react-native';

import { supabase, supabaseConfigured } from './src/lib/supabase';
import { createBookingRequest } from './src/services/bookingService';
import { getPublishedServices } from './src/services/catalogservice';
import { getAvailableSlots } from './src/services/availabilityService';
import CustomerOrders from './src/components/CustomerOrders';
import ProviderDashboard from './src/components/ProviderDashboard';
import AdminDashboard from './src/components/AdminDashboard';

const C = {
  wine: '#451426',
  burgundy: '#681D35',
  rose: '#C18B8B',
  gold: '#D2B78D',
  ivory: '#FAF6EF',
  white: '#FFFFFF',
  ink: '#292126',
  muted: '#8D8183',
  line: '#E9DED7',
  success: '#397A5A',
  warning: '#B7791F'
};

function Field({ label, value, onChangeText, placeholder, keyboardType, secureTextEntry, multiline }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.muted}
        keyboardType={keyboardType || 'default'}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        textAlign="right"
        autoCapitalize="none"
        style={[styles.input, multiline && styles.multiline]}
      />
    </View>
  );
}

function Button({ title, onPress, loading, disabled, secondary }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading || disabled}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        (loading || disabled) && styles.disabled
      ]}
    >
      {loading ? (
        <ActivityIndicator color={secondary ? C.burgundy : C.white} />
      ) : (
        <Text style={secondary ? styles.secondaryButtonText : styles.buttonText}>
          {title}
        </Text>
      )}
    </TouchableOpacity>
  );
}

function formatPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'السعر عند الطلب';
  return `${number.toLocaleString('en-US')} ر.س`;
}

function formatSlotTime(value) {
  return new Date(value).toLocaleTimeString('ar-SA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Riyadh'
  });
}

function getDayRange(date) {
  const start = new Date(`${date}T00:00:00+03:00`);
  const end = new Date(`${date}T23:59:59+03:00`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error('تاريخ المناسبة غير صحيح.');
  }

  return {
    fromDate: start.toISOString(),
    toDate: end.toISOString()
  };
}

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const [eventType, setEventType] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [city, setCity] = useState('بريدة');
  const [neighborhood, setNeighborhood] = useState('');
  const [guests, setGuests] = useState('');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');

  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [selectedService, setSelectedService] = useState(null);

  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);

  useEffect(() => {
    let mounted = true;
    let subscription;

    async function initialize() {
      if (!supabaseConfigured || !supabase) {
        setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (mounted) {
          setSession(data?.session ?? null);
        }

        const listener = supabase.auth.onAuthStateChange(
          (_event, currentSession) => {
            if (mounted) {
              setSession(currentSession);
            }
          }
        );

        subscription = listener.data?.subscription;
      } catch (error) {
        Alert.alert('تعذر الاتصال', error.message || 'حدث خطأ.');
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initialize();

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || !supabase) {
      setServices([]);
      setSelectedService(null);
      setSlots([]);
      setSelectedSlot(null);
      return;
    }

    let active = true;

    async function loadProfileAndServices() {
      setServicesLoading(true);

      try {
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('full_name, phone')
          .eq('id', session.user.id)
          .maybeSingle();

        if (profileError) throw profileError;

        if (active && profile) {
          setName(profile.full_name || '');
          setPhone(profile.phone || '');
        }

        const results = await getPublishedServices({ city });

        if (active) setServices(results);
      } catch (error) {
        if (active) {
          setServices([]);
          Alert.alert(
            'تعذر تحميل الخدمات',
            error.message || 'حاولي تحديث القائمة لاحقاً.'
          );
        }
      } finally {
        if (active) setServicesLoading(false);
      }
    }

    loadProfileAndServices();

    return () => {
      active = false;
    };
  }, [session, city]);

  useEffect(() => {
    if (!selectedService || !eventDate) {
      setSlots([]);
      setSelectedSlot(null);
      return;
    }

    let active = true;

    async function loadSlots() {
      setSlotsLoading(true);
      setSlots([]);
      setSelectedSlot(null);

      try {
        const range = getDayRange(eventDate);

        const results = await getAvailableSlots({
          serviceId: selectedService.id,
          fromDate: range.fromDate,
          toDate: range.toDate
        });

        const matching = results.filter(slot => {
          const slotDate = new Date(slot.starts_at).toLocaleDateString(
            'en-CA',
            { timeZone: 'Asia/Riyadh' }
          );

          return slotDate === eventDate;
        });

        if (active) setSlots(matching);
      } catch (error) {
        if (active) {
          setSlots([]);
          Alert.alert(
            'تعذر تحميل المواعيد',
            error.message || 'حاولي مرة أخرى.'
          );
        }
      } finally {
        if (active) setSlotsLoading(false);
      }
    }

    loadSlots();

    return () => {
      active = false;
    };
  }, [selectedService, eventDate]);

  function checkConnection() {
    if (!supabaseConfigured || !supabase) {
      Alert.alert(
        'الاتصال غير جاهز',
        'لم نربط قاعدة بيانات VILORA بعد.'
      );
      return false;
    }

    return true;
  }

  async function signIn() {
    if (!checkConnection()) return;

    if (!email.trim() || !password) {
      Alert.alert('معلومات ناقصة', 'أدخلي البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setBusy(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (error) throw error;
      setSession(data.session);
    } catch (error) {
      Alert.alert('تعذر تسجيل الدخول', error.message || 'حاولي مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  async function signUp() {
    if (!checkConnection()) return;

    if (!name.trim() || !phone.trim()) {
      Alert.alert('معلومات ناقصة', 'أدخلي الاسم ورقم الهاتف.');
      return;
    }

    if (!email.trim() || password.length < 8) {
      Alert.alert(
        'تحققي من البيانات',
        'أدخلي بريدك الإلكتروني وكلمة مرور من 8 أحرف على الأقل.'
      );
      return;
    }

    setBusy(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
            phone: phone.trim()
          }
        }
      });

      if (error) throw error;

      if (data.session) {
        setSession(data.session);
        Alert.alert('أهلاً بك', 'تم إنشاء حسابك.');
      } else {
        Alert.alert(
          'تحققي من بريدك',
          'أرسلنا رسالة لتأكيد الحساب. بعد التأكيد يمكنك تسجيل الدخول.'
        );
      }
    } catch (error) {
      Alert.alert('تعذر إنشاء الحساب', error.message || 'حاولي مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  async function refreshServices() {
    setServicesLoading(true);

    try {
      const results = await getPublishedServices({ city });
      setServices(results);
    } catch (error) {
      Alert.alert('تعذر التحديث', error.message || 'حاولي لاحقاً.');
    } finally {
      setServicesLoading(false);
    }
  }

  async function submitBooking() {
    if (!checkConnection()) return;

    if (
      !eventType.trim() ||
      !eventDate.trim() ||
      !city.trim() ||
      !guests.trim()
    ) {
      Alert.alert('معلومات ناقصة', 'أكملي بيانات المناسبة.');
      return;
    }

    if (!selectedService || !selectedSlot) {
      Alert.alert(
        'اختاري الخدمة والموعد',
        'لا يمكن إرسال طلب حجز دون اختيار خدمة منشورة وموعد متاح.'
      );
      return;
    }

    setBusy(true);

    try {
      const result = await createBookingRequest({
        eventType,
        eventDate,
        city,
        neighborhood,
        guestCount: Number(guests),
        budget: budget.trim() ? Number(budget) : null,
        notes,
        items: [{
          service_id: selectedService.id,
          slot_id: selectedSlot.id,
          quantity: 1
        }]
      });

      Alert.alert(
        'تم استلام طلبك',
        `رقم الطلب:\n${result.id}\n\nالإجمالي المبدئي: ${formatPrice(result.subtotal)}\n\nالحالة: بانتظار مراجعة الإدارة وتأكيد التوافر والدفع.`
      );

      setEventType('');
      setEventDate('');
      setNeighborhood('');
      setGuests('');
      setBudget('');
      setNotes('');
      setSelectedService(null);
      setSelectedSlot(null);
      setSlots([]);
    } catch (error) {
      Alert.alert(
        'لم يتم إرسال الطلب',
        error.message || 'حدث خطأ أثناء إرسال الطلب.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!checkConnection()) return;

    setBusy(true);

    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;

      setSession(null);
      setServices([]);
      setSelectedService(null);
      setSelectedSlot(null);
    } catch (error) {
      Alert.alert('تعذر تسجيل الخروج', error.message || 'حاولي مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color={C.burgundy} />
        <Text style={styles.logo}>VILORA</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor={C.ivory} />

      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={styles.logo}>VILORA</Text>
            <Text style={styles.tagline}>YOUR MOMENT. YOUR STORY.</Text>
          </View>

          {!supabaseConfigured ? (
            <View style={styles.card}>
              <Text style={styles.title}>أهلاً بك في VILORA</Text>
              <Text style={styles.paragraph}>
                منصة تخطيط المناسبات واكتشاف الخدمات وحجزها.
              </Text>
              <View style={styles.noticeBox}>
                <Text style={styles.noticeTitle}>قاعدة البيانات غير مربوطة</Text>
                <Text style={styles.paragraph}>
                  لم يتم تفعيل الحسابات أو الحجوزات بعد. سنكمل إعداد الاتصال قبل التشغيل.
                </Text>
              </View>
            </View>
          ) : !session ? (
            <View style={styles.card}>
              <Text style={styles.title}>أهلاً بك في VILORA</Text>
              <Text style={styles.paragraph}>
                سجلي الدخول أو أنشئي حساباً جديداً للبدء.
              </Text>

              <Field label="الاسم الكامل" value={name} onChangeText={setName} placeholder="الاسم الكامل" />
              <Field label="رقم الهاتف" value={phone} onChangeText={setPhone} placeholder="05XXXXXXXX" keyboardType="phone-pad" />
              <Field label="البريد الإلكتروني" value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address" />
              <Field label="كلمة المرور" value={password} onChangeText={setPassword} placeholder="8 أحرف على الأقل" secureTextEntry />

              <Button title="تسجيل الدخول" onPress={signIn} loading={busy} />
              <Button title="إنشاء حساب جديد" onPress={signUp} loading={busy} secondary />
            </View>
          ) : (
            <>
              <View style={styles.hero}>
                <Text style={styles.heroTitle}>لحظتك تستحق الأفضل</Text>
                <Text style={styles.heroText}>
                  اكتشفي الخدمات المعتمدة واختاري الموعد المناسب لمناسبتك.
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.title}>تفاصيل المناسبة</Text>

                <Field label="اسم صاحب المناسبة" value={name} onChangeText={setName} placeholder="الاسم الكامل" />
                <Field label="رقم التواصل" value={phone} onChangeText={setPhone} placeholder="05XXXXXXXX" keyboardType="phone-pad" />
                <Field label="نوع المناسبة" value={eventType} onChangeText={setEventType} placeholder="زفاف، ملكة، تخرج..." />
                <Field label="تاريخ المناسبة" value={eventDate} onChangeText={setEventDate} placeholder="YYYY-MM-DD" />
                <Field label="المدينة" value={city} onChangeText={setCity} placeholder="بريدة، عنيزة، الرس..." />
                <Field label="الحي" value={neighborhood} onChangeText={setNeighborhood} placeholder="اسم الحي" />
                <Field label="عدد الضيوف" value={guests} onChangeText={setGuests} placeholder="عدد الضيوف" keyboardType="number-pad" />
                <Field label="الميزانية المتوقعة (ر.س)" value={budget} onChangeText={setBudget} placeholder="اختياري" keyboardType="decimal-pad" />
                <Field label="ملاحظات إضافية" value={notes} onChangeText={setNotes} placeholder="اكتبي تفاصيل احتياجاتك..." multiline />

                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>الخدمات المتاحة</Text>
                  <TouchableOpacity onPress={refreshServices} disabled={servicesLoading}>
                    <Text style={styles.refreshText}>تحديث القائمة</Text>
                  </TouchableOpacity>
                </View>

                {servicesLoading ? (
                  <ActivityIndicator color={C.burgundy} style={styles.loader} />
                ) : services.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyTitle}>لا توجد خدمات منشورة حالياً</Text>
                    <Text style={styles.paragraph}>
                      ستظهر هنا الخدمات الحقيقية بعد اعتماد مقدمي الخدمات ونشر عروضهم.
                    </Text>
                  </View>
                ) : (
                  services.map(service => (
                    <TouchableOpacity
                      key={service.id}
                      onPress={() => {
                        setSelectedService(service);
                        setSelectedSlot(null);
                      }}
                      style={[
                        styles.serviceCard,
                        selectedService?.id === service.id && styles.selectedCard
                      ]}
                    >
                      <Text style={styles.serviceName}>{service.name}</Text>
                      <Text style={styles.serviceMeta}>{service.category} · {service.city}</Text>
                      <Text style={styles.servicePrice}>{formatPrice(service.base_price)}</Text>
                      <Text style={styles.providerName}>
                        {service.providers?.business_name || 'مقدم خدمة معتمد'}
                      </Text>
                      {selectedService?.id === service.id && (
                        <Text style={styles.selectedText}>تم اختيار هذه الخدمة</Text>
                      )}
                    </TouchableOpacity>
                  ))
                )}

                {selectedService && (
                  <>
                    <Text style={styles.sectionTitle}>المواعيد المتاحة</Text>

                    {!eventDate.trim() ? (
                      <Text style={styles.paragraph}>أدخلي تاريخ المناسبة أولاً لعرض المواعيد.</Text>
                    ) : slotsLoading ? (
                      <ActivityIndicator color={C.burgundy} style={styles.loader} />
                    ) : slots.length === 0 ? (
                      <View style={styles.emptyBox}>
                        <Text style={styles.paragraph}>لا توجد مواعيد متاحة لهذه الخدمة في التاريخ المحدد.</Text>
                      </View>
                    ) : (
                      <View style={styles.slotGrid}>
                        {slots.map(slot => (
                          <TouchableOpacity
                            key={slot.id}
                            onPress={() => setSelectedSlot(slot)}
                            style={[
                              styles.slotButton,
                              selectedSlot?.id === slot.id && styles.slotSelected
                            ]}
                          >
                            <Text style={[
                              styles.slotText,
                              selectedSlot?.id === slot.id && styles.slotTextSelected
                            ]}>
                              {formatSlotTime(slot.starts_at)}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </>
                )}

                {selectedService && selectedSlot && (
                  <View style={styles.summaryBox}>
                    <Text style={styles.summaryTitle}>ملخص اختيارك</Text>
                    <Text style={styles.summaryText}>{selectedService.name}</Text>
                    <Text style={styles.summaryText}>
                      الموعد: {formatSlotTime(selectedSlot.starts_at)}
                    </Text>
                    <Text style={styles.summaryText}>
                      السعر الأساسي: {formatPrice(selectedService.base_price)}
                    </Text>
                    <Text style={styles.smallNotice}>
                      السعر النهائي وأي رسوم إضافية تخضع لمراجعة الطلب وتأكيد مقدم الخدمة.
                    </Text>
                  </View>
                )}

                <Button
                  title="إرسال طلب الحجز"
                  onPress={submitBooking}
                  loading={busy}
                  disabled={!selectedService || !selectedSlot}
                />

                <Text style={styles.smallNotice}>
                  إرسال الطلب لا يعني تأكيد الحجز. يصبح الحجز مؤكداً بعد مراجعة الطلب والتحقق من التوافر واستيفاء شروط الدفع.
                </Text>
              </View>

              <CustomerOrders />
              <ProviderDashboard />
              <AdminDashboard />

              <Button title="تسجيل الخروج" onPress={signOut} loading={busy} secondary />
            </>
          )}

          <View style={styles.footer}>
            <Text style={styles.footerLogo}>VILORA</Text>
            <Text style={styles.footerText}>نصنع مساحة أجمل للاحتفال بلحظاتك.</Text>
            <Text style={styles.footerText}>© VILORA</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.ivory },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.ivory
  },
  container: { padding: 20, flexGrow: 1 },
  header: { alignItems: 'center', paddingVertical: 24 },
  logo: {
    fontSize: 38,
    fontWeight: '900',
    color: C.burgundy,
    letterSpacing: 7
  },
  tagline: { fontSize: 9, color: C.muted, letterSpacing: 2, marginTop: 5 },
  card: {
    backgroundColor: C.white,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: C.line,
    marginTop: 16
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: C.wine,
    textAlign: 'right',
    marginBottom: 12
  },
  paragraph: {
    color: C.muted,
    lineHeight: 24,
    textAlign: 'right',
    marginTop: 7
  },
  noticeBox: {
    backgroundColor: C.ivory,
    borderWidth: 1,
    borderColor: C.gold,
    borderRadius: 14,
    padding: 15,
    marginTop: 16
  },
  noticeTitle: {
    color: C.wine,
    fontWeight: '800',
    textAlign: 'right'
  },
  hero: {
    backgroundColor: C.wine,
    padding: 24,
    borderRadius: 18,
    marginTop: 10
  },
  heroTitle: {
    fontSize: 25,
    fontWeight: '900',
    color: C.white,
    textAlign: 'right'
  },
  heroText: {
    color: '#EBDDE1',
    textAlign: 'right',
    marginTop: 9,
    lineHeight: 24
  },
  field: { marginTop: 15 },
  label: {
    fontWeight: '700',
    color: C.wine,
    textAlign: 'right',
    marginBottom: 8
  },
  input: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: C.ink,
    backgroundColor: C.ivory,
    fontSize: 14
  },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  button: {
    backgroundColor: C.burgundy,
    borderRadius: 12,
    padding: 17,
    alignItems: 'center',
    marginTop: 18
  },
  buttonText: { color: C.white, fontSize: 15, fontWeight: '800' },
  secondaryButton: {
    backgroundColor: C.ivory,
    borderWidth: 1,
    borderColor: C.gold
  },
  secondaryButtonText: { color: C.burgundy, fontWeight: '800' },
  disabled: { opacity: 0.5 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 25,
    marginBottom: 10
  },
  sectionTitle: {
    color: C.wine,
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'right',
    marginTop: 18,
    marginBottom: 8
  },
  refreshText: { color: C.burgundy, fontWeight: '700' },
  loader: { marginVertical: 20 },
  emptyBox: {
    backgroundColor: C.ivory,
    borderRadius: 13,
    padding: 15,
    borderWidth: 1,
    borderColor: C.line,
    marginTop: 8
  },
  emptyTitle: {
    color: C.wine,
    fontWeight: '800',
    textAlign: 'right'
  },
  serviceCard: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 14,
    padding: 15,
    marginTop: 10,
    backgroundColor: C.white
  },
  selectedCard: {
    borderColor: C.burgundy,
    borderWidth: 2,
    backgroundColor: '#FCF6F6'
  },
  serviceName: {
    color: C.wine,
    fontSize: 17,
    fontWeight: '900',
    textAlign: 'right'
  },
  serviceMeta: {
    color: C.muted,
    textAlign: 'right',
    marginTop: 6
  },
  servicePrice: {
    color: C.burgundy,
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'right',
    marginTop: 9
  },
  providerName: {
    color: C.muted,
    textAlign: 'right',
    marginTop: 5
  },
  selectedText: {
    color: C.success,
    fontWeight: '800',
    textAlign: 'right',
    marginTop: 8
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10
  },
  slotButton: {
    borderWidth: 1,
    borderColor: C.gold,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 17,
    backgroundColor: C.white
  },
  slotSelected: { backgroundColor: C.burgundy, borderColor: C.burgundy },
  slotText: { color: C.wine, fontWeight: '700' },
  slotTextSelected: { color: C.white },
  summaryBox: {
    backgroundColor: C.ivory,
    borderWidth: 1,
    borderColor: C.gold,
    borderRadius: 14,
    padding: 15,
    marginTop: 18
  },
  summaryTitle: {
    color: C.wine,
    fontWeight: '900',
    textAlign: 'right',
    fontSize: 16
  },
  summaryText: { color: C.ink, textAlign: 'right', marginTop: 8 },
  smallNotice: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 20,
    textAlign: 'right',
    marginTop: 15
  },
  footer: { alignItems: 'center', paddingVertical: 30 },
  footerLogo: {
    fontSize: 22,
    color: C.burgundy,
    fontWeight: '900',
    letterSpacing: 5
  },
  footerText: { color: C.muted, fontSize: 11, marginTop: 8 }
});
