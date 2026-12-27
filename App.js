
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
  const [authMode, setAuthMode] = useState('signup');
  const [authMessage, setAuthMessage] = useState('');
  const [authMessageType, setAuthMessageType] = useState('info');
  const [awaitingEmailConfirmation, setAwaitingEmailConfirmation] = useState(false);
  const [awaitingPhoneConfirmation, setAwaitingPhoneConfirmation] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState('');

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

  function authErrorMessage(error) {
    const message = String(error?.message || '');
    if (/invalid login credentials/i.test(message)) {
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تحققي منهما وحاولي مجدداً.';
    }
    if (/user already registered|already been registered/i.test(message)) {
      return 'هذا البريد مسجّل مسبقاً. اختاري «تسجيل الدخول» بدلاً من إنشاء حساب جديد.';
    }
    if (/password.*(weak|short|least)|at least 8 characters/i.test(message)) {
      return 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.';
    }
    if (/email.*(invalid|valid)/i.test(message)) {
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    }
    return message || 'حدث خطأ غير متوقع. حاولي مرة أخرى.';
  }

  function normalizeSaudiPhone(value) {
    const digits = String(value || '').replace(/[^0-9+]/g, '');
    if (/^05\\d{8}$/.test(digits)) return '+966' + digits.slice(1);
    if (/^5\\d{8}$/.test(digits)) return '+966' + digits;
    if (/^9665\\d{8}$/.test(digits)) return '+' + digits;
    if (/^\\+9665\\d{8}$/.test(digits)) return digits;
    return '';
  }

  async function signIn() {
    if (!supabaseConfigured || !supabase) {
      setAuthMessageType('error');
      setAuthMessage('الاتصال بقاعدة بيانات VILORA غير جاهز حالياً.');
      return;
    }

    const normalizedPhone = normalizeSaudiPhone(phone);
    const isLegacyEmail = email.trim().includes('@');
    if ((!normalizedPhone && !isLegacyEmail) || !password) {
      setAuthMessageType('error');
      setAuthMessage('أدخلي رقم الجوال السعودي وكلمة المرور. ويمكن استخدام بريد الحساب السابق مؤقتاً.');
      return;
    }

    setBusy(true);
    setAuthMessageType('info');
    setAuthMessage('جارٍ التحقق من بيانات الدخول...');
    try {
      const credentials = isLegacyEmail
        ? { email: email.trim(), password }
        : { phone: normalizedPhone, password };
      const { data, error } = await supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (!data?.session) throw new Error('لم يتم إنشاء جلسة دخول. تحققي من تأكيد الحساب.');
      setSession(data.session);
      setAwaitingEmailConfirmation(false);
      setAuthMessageType('success');
      setAuthMessage('تم تسجيل الدخول بنجاح.');
    } catch (error) {
      setAuthMessageType('error');
      setAuthMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmationEmail() {
    if (!supabaseConfigured || !supabase) {
      setAuthMessageType('error');
      setAuthMessage('الاتصال بقاعدة بيانات VILORA غير جاهز حالياً.');
      return;
    }
    if (!email.trim()) {
      setAuthMessageType('error');
      setAuthMessage('أدخلي البريد الإلكتروني أولاً لإعادة إرسال رسالة التأكيد.');
      return;
    }
    setBusy(true);
    setAuthMessageType('info');
    setAuthMessage('جارٍ إعادة إرسال رسالة التأكيد...');
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: 'https://vilora-navy.vercel.app' }
      });
      if (error) throw error;
      setAuthMessageType('success');
      setAuthMessage('أعدنا إرسال رسالة التأكيد. افتحي أحدث رسالة وصلتك، ثم اضغطي رابط التأكيد.');
    } catch (error) {
      setAuthMessageType('error');
      setAuthMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function signUp() {
    if (!supabaseConfigured || !supabase) {
      setAuthMessageType('error');
      setAuthMessage('الاتصال بقاعدة بيانات VILORA غير جاهز حالياً.');
      return;
    }

    const normalizedPhone = normalizeSaudiPhone(phone);
    if (!name.trim() || !normalizedPhone) {
      setAuthMessageType('error');
      setAuthMessage('أدخلي الاسم الكامل ورقم جوال سعودي صحيح يبدأ بـ 05.');
      return;
    }
    if (password.length < 8) {
      setAuthMessageType('error');
      setAuthMessage('كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.');
      return;
    }
    if (email.trim() && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email.trim())) {
      setAuthMessageType('error');
      setAuthMessage('صيغة البريد الإلكتروني غير صحيحة، أو اتركيه فارغاً لأنه اختياري.');
      return;
    }

    setBusy(true);
    setAuthMessageType('info');
    setAuthMessage('جارٍ إنشاء حسابك باستخدام رقم الجوال...');
    try {
      const { data, error } = await supabase.auth.signUp({
        phone: normalizedPhone,
        password,
        options: {
          data: {
            full_name: name.trim(),
            phone: normalizedPhone,
            email_optional: email.trim() || null
          }
        }
      });
      if (error) throw error;

      if (data?.session) {
        setSession(data.session);
        setAuthMessageType('success');
        setAuthMessage('أهلاً بك في VILORA، تم إنشاء حسابك.');
      } else {
        setAwaitingPhoneConfirmation(true);
        setAuthMessageType('success');
        setAuthMessage('أرسلنا رمز تحقق إلى رقم جوالك. أدخلي الرمز أدناه لتفعيل الحساب.');
      }
    } catch (error) {
      setAuthMessageType('error');
      const message = String(error?.message || '');
      if (/phone.*(disabled|not enabled)|sms.*(provider|configured)/i.test(message)) {
        setAuthMessage('تسجيل الجوال يحتاج تفعيل مزوّد رسائل SMS في إعدادات Supabase قبل إرسال رمز التحقق.');
      } else if (/rate limit/i.test(message)) {
        setAuthMessage('تم تجاوز حد إرسال رموز التحقق مؤقتاً. انتظري قبل طلب رمز جديد.');
      } else {
        setAuthMessage(authErrorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  async function verifyPhoneCode() {
    const normalizedPhone = normalizeSaudiPhone(phone);
    if (!normalizedPhone || !/^\\d{6}$/.test(phoneOtp.trim())) {
      setAuthMessageType('error');
      setAuthMessage('أدخلي رمز التحقق المكوّن من 6 أرقام.');
      return;
    }
    setBusy(true);
    setAuthMessageType('info');
    setAuthMessage('جارٍ التحقق من الرمز...');
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        phone: normalizedPhone,
        token: phoneOtp.trim(),
        type: 'sms'
      });
      if (error) throw error;
      if (!data?.session) throw new Error('تم التحقق لكن لم تُنشأ جلسة دخول. حاولي تسجيل الدخول برقم الجوال.');
      setSession(data.session);
      setAwaitingPhoneConfirmation(false);
      setPhoneOtp('');
      setAuthMessageType('success');
      setAuthMessage('تم تأكيد رقم جوالك وإنشاء حسابك بنجاح.');
    } catch (error) {
      setAuthMessageType('error');
      setAuthMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function resendPhoneCode() {
    const normalizedPhone = normalizeSaudiPhone(phone);
    if (!normalizedPhone) return;
    setBusy(true);
    setAuthMessageType('info');
    setAuthMessage('جارٍ إعادة إرسال رمز التحقق...');
    try {
      const { error } = await supabase.auth.resend({ type: 'sms', phone: normalizedPhone });
      if (error) throw error;
      setAuthMessageType('success');
      setAuthMessage('تم طلب إرسال رمز جديد إلى جوالك.');
    } catch (error) {
      setAuthMessageType('error');
      setAuthMessage(authErrorMessage(error));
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
                {authMode === 'signup'
                  ? 'أنشئي حسابك للبدء باكتشاف خدمات المناسبات والحجوزات.'
                  : 'سجّلي الدخول للعودة إلى حسابك ومتابعة طلباتك.'}
              </Text>

              <View style={styles.authSwitchRow}>
                <TouchableOpacity
                  onPress={() => { setAuthMode('login'); setAuthMessage(''); }}
                  disabled={busy}
                  style={[styles.authSwitchButton, authMode === 'login' && styles.authSwitchActive]}
                >
                  <Text style={[styles.authSwitchText, authMode === 'login' && styles.authSwitchActiveText]}>تسجيل الدخول</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => { setAuthMode('signup'); setAuthMessage(''); }}
                  disabled={busy}
                  style={[styles.authSwitchButton, authMode === 'signup' && styles.authSwitchActive]}
                >
                  <Text style={[styles.authSwitchText, authMode === 'signup' && styles.authSwitchActiveText]}>حساب جديد</Text>
                </TouchableOpacity>
              </View>

              {authMode === 'signup' ? (
                <>
                  <Field label="الاسم الكامل" value={name} onChangeText={setName} placeholder="الاسم الكامل" />
                  <Field label="رقم الجوال" value={phone} onChangeText={setPhone} placeholder="05XXXXXXXX" keyboardType="phone-pad" />
                  <Field label="البريد الإلكتروني (اختياري)" value={email} onChangeText={setEmail} placeholder="name@example.com — يمكنك تركه فارغاً" keyboardType="email-address" />
                </>
              ) : (
                <>
                  <Field label="رقم الجوال" value={phone} onChangeText={setPhone} placeholder="05XXXXXXXX" keyboardType="phone-pad" />
                  <Field label="البريد للحساب السابق (اختياري)" value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address" />
                </>
              )}
              <Field label="كلمة المرور" value={password} onChangeText={setPassword} placeholder={authMode === 'signup' ? '8 أحرف على الأقل' : 'كلمة المرور'} secureTextEntry />

              {authMessage ? (
                <View style={[
                  styles.authMessage,
                  authMessageType === 'error' && styles.authMessageError,
                  authMessageType === 'success' && styles.authMessageSuccess
                ]}>
                  <Text style={styles.authMessageText}>{authMessage}</Text>
                </View>
              ) : null}

              {awaitingPhoneConfirmation ? (
                <>
                  <Field label="رمز التحقق المرسل إلى الجوال" value={phoneOtp} onChangeText={setPhoneOtp} placeholder="••••••" keyboardType="number-pad" />
                  <Button title="تأكيد رقم الجوال" onPress={verifyPhoneCode} loading={busy} />
                  <TouchableOpacity onPress={resendPhoneCode} disabled={busy} style={{ alignItems: 'center', paddingVertical: 10 }}>
                    <Text style={styles.refreshText}>إعادة إرسال رمز التحقق</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Button
                  title={authMode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول'}
                  onPress={authMode === 'signup' ? signUp : signIn}
                  loading={busy}
                />
              )}
              {awaitingEmailConfirmation && authMode === 'login' ? (
                <TouchableOpacity onPress={resendConfirmationEmail} disabled={busy} style={{ alignItems: 'center', paddingVertical: 10 }}>
                  <Text style={styles.refreshText}>إعادة إرسال رسالة التأكيد</Text>
                </TouchableOpacity>
              ) : null}
              <Text style={styles.authHint}>
                {authMode === 'signup'
                  ? 'سنرسل رمز تحقق إلى رقم جوالك. البريد الإلكتروني اختياري.'
                  : 'الدخول برقم الجوال وكلمة المرور. للحساب السابق المرتبط بالبريد، يمكن إدخال البريد مؤقتاً.'}
              </Text>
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
  authSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
    padding: 5,
    borderRadius: 13,
    backgroundColor: C.ivory,
    borderWidth: 1,
    borderColor: C.line
  },
  authSwitchButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 9,
    alignItems: 'center'
  },
  authSwitchActive: {
    backgroundColor: C.burgundy
  },
  authSwitchText: {
    color: C.muted,
    fontWeight: '800',
    fontSize: 13
  },
  authSwitchActiveText: {
    color: C.white
  },
  authMessage: {
    marginTop: 16,
    padding: 13,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: C.gold,
    backgroundColor: '#FBF7EF'
  },
  authMessageError: {
    borderColor: '#C76B6B',
    backgroundColor: '#FFF4F2'
  },
  authMessageSuccess: {
    borderColor: C.success,
    backgroundColor: '#F1F8F3'
  },
  authMessageText: {
    color: C.ink,
    textAlign: 'right',
    lineHeight: 22,
    fontSize: 13
  },
  authHint: {
    color: C.muted,
    textAlign: 'right',
    lineHeight: 21,
    fontSize: 11,
    marginTop: 12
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
