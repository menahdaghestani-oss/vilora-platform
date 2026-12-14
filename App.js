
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

import {
  supabase,
  supabaseConfigured
} from './src/lib/supabase';

import { createBookingRequest } from './src/services/bookingService';

const COLORS = {
  wine: '#451426',
  burgundy: '#681D35',
  rose: '#C18B8B',
  gold: '#D2B78D',
  ivory: '#FAF6EF',
  white: '#FFFFFF',
  ink: '#292126',
  muted: '#8D8183',
  border: '#E9DED7'
};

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
  const [city, setCity] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [guests, setGuests] = useState('');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    let mounted = true;
    let subscription = null;

    async function initializeApp() {
      if (!supabaseConfigured || !supabase) {
        if (mounted) setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) throw error;

        if (mounted) {
          setSession(data?.session ?? null);
        }

        const authListener = supabase.auth.onAuthStateChange(
          (_event, currentSession) => {
            if (mounted) {
              setSession(currentSession);
            }
          }
        );

        subscription = authListener.data?.subscription ?? null;
      } catch (error) {
        if (mounted) {
          Alert.alert(
            'تعذر الاتصال',
            error.message || 'حدث خطأ أثناء تهيئة التطبيق.'
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initializeApp();

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  function checkConnection() {
    if (!supabaseConfigured || !supabase) {
      Alert.alert(
        'الاتصال غير جاهز',
        'لم نربط قاعدة بيانات VILORA بعد. سنكمل إعداد الاتصال قبل تفعيل الحسابات والحجوزات.'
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
      Alert.alert(
        'تعذر تسجيل الدخول',
        error.message || 'حاولي مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function signUp() {
    if (!checkConnection()) return;

    if (!name.trim() || !phone.trim()) {
      Alert.alert('معلومات ناقصة', 'أدخلي الاسم ورقم الهاتف أولاً.');
      return;
    }

    if (!email.trim() || password.length < 8) {
      Alert.alert(
        'تحققي من البيانات',
        'أدخلي البريد الإلكتروني وكلمة مرور من 8 أحرف على الأقل.'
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
        Alert.alert('أهلاً بك في VILORA', 'تم إنشاء حسابك بنجاح.');
      } else {
        Alert.alert(
          'تم إرسال طلب التسجيل',
          'تحققي من بريدك الإلكتروني لتأكيد الحساب، ثم سجلي الدخول.'
        );
      }
    } catch (error) {
      Alert.alert(
        'تعذر إنشاء الحساب',
        error.message || 'حاولي مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitBooking() {
    if (!checkConnection()) return;

    if (
      !name.trim() ||
      !phone.trim() ||
      !eventType.trim() ||
      !eventDate.trim() ||
      !city.trim() ||
      !guests.trim()
    ) {
      Alert.alert(
        'معلومات ناقصة',
        'أكملي جميع المعلومات، بما فيها عدد الضيوف.'
      );
      return;
    }

    setBusy(true);

    try {
      const result = await createBookingRequest({
        customerName: name.trim(),
        customerPhone: phone.trim(),
        eventType: eventType.trim(),
        eventDate: eventDate.trim(),
        city: city.trim(),
        neighborhood: neighborhood.trim(),
        guestCount: Number(guests),
        budget: budget.trim() ? Number(budget) : null,
        notes: notes.trim(),
        items: []
      });

      Alert.alert(
        'تم استلام طلبك',
        `رقم الطلب: ${result.booking.id}\nالحالة: بانتظار مراجعة إدارة VILORA.`
      );

      setName('');
      setPhone('');
      setEventType('');
      setEventDate('');
      setCity('');
      setNeighborhood('');
      setGuests('');
      setBudget('');
      setNotes('');
    } catch (error) {
      Alert.alert(
        'لم يتم إرسال الطلب',
        error.message || 'حدث خطأ أثناء إرسال طلبك.'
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
    } catch (error) {
      Alert.alert(
        'تعذر تسجيل الخروج',
        error.message || 'حاولي مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.loading}>
        <ActivityIndicator size="large" color={COLORS.burgundy} />
        <Text style={styles.loadingText}>VILORA</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={COLORS.ivory}
      />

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

              <Text style={styles.description}>
                منصة متكاملة لتخطيط المناسبات واكتشاف الخدمات وحجزها.
              </Text>

              <View style={styles.statusBox}>
                <Text style={styles.statusTitle}>
                  قاعدة البيانات غير مربوطة بعد
                </Text>
                <Text style={styles.statusText}>
                  نحن الآن نجهز ملفات التطبيق. بعد إعداد اتصال قاعدة البيانات
                  سنفعّل تسجيل الحسابات والخدمات والحجوزات.
                </Text>
              </View>

              <Text style={styles.notice}>
                لم يتم إرسال أي حجز أو حفظ أي بيانات حالياً.
              </Text>
            </View>
          ) : !session ? (
            <View style={styles.card}>
              <Text style={styles.title}>أهلاً بك في VILORA</Text>

              <Text style={styles.description}>
                سجلي الدخول أو أنشئي حساباً جديداً للبدء بتخطيط مناسبتك.
              </Text>

              <Field
                label="الاسم"
                value={name}
                onChangeText={setName}
                placeholder="الاسم الكامل"
              />

              <Field
                label="رقم الهاتف"
                value={phone}
                onChangeText={setPhone}
                placeholder="05XXXXXXXX"
                keyboardType="phone-pad"
              />

              <Field
                label="البريد الإلكتروني"
                value={email}
                onChangeText={setEmail}
                placeholder="name@example.com"
                keyboardType="email-address"
              />

              <Field
                label="كلمة المرور"
                value={password}
                onChangeText={setPassword}
                placeholder="8 أحرف على الأقل"
                secureTextEntry
              />

              <ActionButton
                title="تسجيل الدخول"
                onPress={signIn}
                loading={busy}
              />

              <TouchableOpacity
                onPress={signUp}
                style={styles.secondaryButton}
                disabled={busy}
              >
                <Text style={styles.secondaryText}>إنشاء حساب جديد</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.welcome}>
                <Text style={styles.welcomeTitle}>خططي مناسبتك</Text>
                <Text style={styles.welcomeText}>
                  ابدئي بإرسال تفاصيل مناسبتك إلى فريق VILORA.
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.title}>طلب مناسبة جديد</Text>

                <Field
                  label="اسم صاحب المناسبة"
                  value={name}
                  onChangeText={setName}
                  placeholder="الاسم الكامل"
                />

                <Field
                  label="رقم التواصل"
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="05XXXXXXXX"
                  keyboardType="phone-pad"
                />

                <Field
                  label="نوع المناسبة"
                  value={eventType}
                  onChangeText={setEventType}
                  placeholder="زفاف، ملكة، تخرج، عيد ميلاد..."
                />

                <Field
                  label="تاريخ المناسبة"
                  value={eventDate}
                  onChangeText={setEventDate}
                  placeholder="YYYY-MM-DD"
                />

                <Field
                  label="المدينة"
                  value={city}
                  onChangeText={setCity}
                  placeholder="بريدة، عنيزة، الرس..."
                />

                <Field
                  label="الحي"
                  value={neighborhood}
                  onChangeText={setNeighborhood}
                  placeholder="اسم الحي"
                />

                <Field
                  label="عدد الضيوف"
                  value={guests}
                  onChangeText={setGuests}
                  placeholder="عدد تقريبي"
                  keyboardType="number-pad"
                />

                <Field
                  label="الميزانية بالريال"
                  value={budget}
                  onChangeText={setBudget}
                  placeholder="الميزانية المتوقعة"
                  keyboardType="decimal-pad"
                />

                <Field
                  label="تفاصيل إضافية"
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="اكتبي احتياجاتك وملاحظاتك..."
                  multiline
                />

                <ActionButton
                  title="إرسال طلب المناسبة"
                  onPress={submitBooking}
                  loading={busy}
                />

                <Text style={styles.notice}>
                  إرسال الطلب لا يعني تأكيد الحجز. ستراجع الإدارة التوافر
                  والتفاصيل وتتواصل معك قبل إصدار التأكيد النهائي.
                </Text>
              </View>

              <TouchableOpacity
                onPress={signOut}
                style={styles.logout}
                disabled={busy}
              >
                <Text style={styles.logoutText}>تسجيل الخروج</Text>
              </TouchableOpacity>
            </>
          )}

          <View style={styles.footer}>
            <Text style={styles.footerLogo}>VILORA</Text>
            <Text style={styles.footerText}>
              نصنع مساحة أجمل للاحتفال بلحظاتك.
            </Text>
            <Text style={styles.footerText}>© VILORA</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secureTextEntry,
  multiline
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>

      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType || 'default'}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        textAlign="right"
        style={[styles.input, multiline && styles.multiline]}
        autoCapitalize="none"
      />
    </View>
  );
}

function ActionButton({ title, onPress, loading }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading}
      style={[styles.actionButton, loading && styles.disabled]}
    >
      {loading ? (
        <ActivityIndicator color={COLORS.white} />
      ) : (
        <Text style={styles.actionText}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.ivory
  },
  container: {
    padding: 20,
    flexGrow: 1
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.ivory
  },
  loadingText: {
    color: COLORS.burgundy,
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: 5,
    marginTop: 15
  },
  header: {
    alignItems: 'center',
    paddingVertical: 24
  },
  logo: {
    fontSize: 38,
    fontWeight: '900',
    color: COLORS.burgundy,
    letterSpacing: 7
  },
  tagline: {
    fontSize: 9,
    color: COLORS.muted,
    letterSpacing: 2,
    marginTop: 5
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 16
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: COLORS.wine,
    textAlign: 'right',
    marginBottom: 10
  },
  description: {
    color: COLORS.muted,
    lineHeight: 24,
    textAlign: 'right',
    marginBottom: 16
  },
  statusBox: {
    backgroundColor: COLORS.ivory,
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 14,
    padding: 16,
    marginTop: 12
  },
  statusTitle: {
    color: COLORS.wine,
    fontWeight: '800',
    fontSize: 16,
    textAlign: 'right'
  },
  statusText: {
    color: COLORS.muted,
    lineHeight: 23,
    textAlign: 'right',
    marginTop: 8
  },
  welcome: {
    backgroundColor: COLORS.wine,
    padding: 24,
    borderRadius: 18,
    marginTop: 10
  },
  welcomeTitle: {
    fontSize: 27,
    fontWeight: '900',
    color: COLORS.white,
    textAlign: 'right'
  },
  welcomeText: {
    color: '#EBDDE1',
    textAlign: 'right',
    marginTop: 8,
    lineHeight: 24
  },
  field: {
    marginTop: 15
  },
  label: {
    fontWeight: '700',
    color: COLORS.wine,
    textAlign: 'right',
    marginBottom: 8
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: COLORS.ink,
    backgroundColor: COLORS.ivory,
    fontSize: 14
  },
  multiline: {
    minHeight: 95,
    textAlignVertical: 'top'
  },
  actionButton: {
    backgroundColor: COLORS.burgundy,
    borderRadius: 12,
    padding: 17,
    alignItems: 'center',
    marginTop: 22
  },
  actionText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800'
  },
  disabled: {
    opacity: 0.6
  },
  secondaryButton: {
    padding: 17,
    alignItems: 'center'
  },
  secondaryText: {
    color: COLORS.burgundy,
    fontWeight: '700'
  },
  notice: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 20,
    textAlign: 'right',
    marginTop: 16
  },
  logout: {
    padding: 18,
    alignItems: 'center'
  },
  logoutText: {
    color: COLORS.burgundy,
    fontWeight: '700'
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 30
  },
  footerLogo: {
    fontSize: 22,
    color: COLORS.burgundy,
    fontWeight: '900',
    letterSpacing: 5
  },
  footerText: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 8
  }
});
