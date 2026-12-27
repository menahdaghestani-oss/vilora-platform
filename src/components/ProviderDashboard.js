import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { supabase } from '../lib/supabase';
import {
  applyAsProvider,
  createProviderService,
  getMyProviderAccount,
  getMyProviderServices
} from '../services/providerservice';
import { createServiceSlot, updateSlotStatus } from '../services/availabilityService';

const C = {
  wine: '#451426', burgundy: '#681D35', gold: '#D2B78D',
  ivory: '#FAF6EF', white: '#FFFFFF', ink: '#292126',
  muted: '#8D8183', line: '#E9DED7', success: '#397A5A',
  warning: '#B7791F'
};

function Input({ label, value, onChangeText, placeholder, keyboardType, multiline }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.muted}
        keyboardType={keyboardType || 'default'}
        multiline={multiline}
        style={[styles.input, multiline && styles.multiline]}
        textAlign="right"
      />
    </View>
  );
}

function Button({ title, onPress, loading, disabled, secondary }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading || disabled}
      style={[styles.button, secondary && styles.secondary, (loading || disabled) && styles.disabled]}
    >
      {loading ? <ActivityIndicator color={secondary ? C.burgundy : C.white} /> :
        <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>}
    </TouchableOpacity>
  );
}

function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ar-SA', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function ProviderDashboard() {
  const [account, setAccount] = useState(null);
  const [services, setServices] = useState([]);
  const [slots, setSlots] = useState([]);
  const [selectedService, setSelectedService] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [capacity, setCapacity] = useState('1');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const provider = await getMyProviderAccount();
      setAccount(provider);
      if (provider?.status === 'approved') {
        const rows = await getMyProviderServices();
        setServices(rows);
        if (selectedService) {
          const current = rows.find(item => item.id === selectedService.id);
          setSelectedService(current || null);
        }
      } else {
        setServices([]);
        setSelectedService(null);
        setSlots([]);
      }
    } catch (error) {
      Alert.alert('تعذر تحميل لوحة مقدم الخدمة', error.message || 'حاولي مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }, [selectedService]);

  const loadSlots = useCallback(async (serviceId) => {
    if (!serviceId) { setSlots([]); return; }
    const { data, error } = await supabase
      .from('service_slots')
      .select('id, service_id, starts_at, ends_at, capacity, reserved_count, status')
      .eq('service_id', serviceId)
      .order('starts_at', { ascending: true });
    if (error) {
      Alert.alert('تعذر تحميل المواعيد', 'لم نتمكن من تحميل مواعيد هذه الخدمة.');
      return;
    }
    setSlots(data || []);
  }, []);

  useEffect(() => { load(); }, []);

  async function submitApplication() {
    if (!businessName.trim() || !city.trim()) {
      Alert.alert('بيانات ناقصة', 'أدخلي اسم النشاط والمدينة.');
      return;
    }
    setBusy(true);
    try {
      const result = await applyAsProvider({ businessName, city });
      setAccount(result);
      Alert.alert('تم استلام طلبك', 'سيظهر نشاطك للعملاء بعد مراجعة واعتماد فريق VILORA.');
    } catch (error) {
      Alert.alert('تعذر إرسال الطلب', error.message || 'حاولي مرة أخرى.');
    } finally { setBusy(false); }
  }

  async function submitService() {
    if (!serviceName.trim() || !category.trim() || !price.trim()) {
      Alert.alert('بيانات ناقصة', 'أدخلي اسم الخدمة والتصنيف والسعر الأساسي.');
      return;
    }
    setBusy(true);
    try {
      const created = await createProviderService({
        name: serviceName, category, description, basePrice: price, city: city || account.city
      });
      setServices(previous => [created, ...previous]);
      setServiceName(''); setCategory(''); setDescription(''); setPrice('');
      Alert.alert('تمت إضافة الخدمة', 'الخدمة محفوظة كمسودة وغير ظاهرة للعملاء حتى اعتمادها ونشرها من الإدارة.');
    } catch (error) {
      Alert.alert('تعذر إضافة الخدمة', error.message || 'حاولي مرة أخرى.');
    } finally { setBusy(false); }
  }

  async function toggleSlot(slot) {
    setBusy(true);
    try {
      await updateSlotStatus({ slotId: slot.id, status: slot.status === 'open' ? 'closed' : 'open' });
      await loadSlots(slot.service_id);
    } catch (error) {
      Alert.alert('تعذر تحديث الموعد', error.message || 'حاولي مرة أخرى.');
    } finally { setBusy(false); }
  }
  async function submitSlot() {
    if (!selectedService || !slotStart.trim() || !slotEnd.trim()) {
      Alert.alert('بيانات ناقصة', 'اختاري خدمة وأدخلي وقت البداية والنهاية.');
      return;
    }
    const start = new Date(slotStart.trim());
    const end = new Date(slotEnd.trim());
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      Alert.alert('صيغة الوقت غير صحيحة', 'استخدمي الصيغة: 2027-01-15T17:00:00');
      return;
    }
    setBusy(true);
    try {
      await createServiceSlot({
        serviceId: selectedService.id,
        startsAt: start,
        endsAt: end,
        capacity: Number(capacity)
      });
      setSlotStart(''); setSlotEnd('');
      await loadSlots(selectedService.id);
      Alert.alert('تمت إضافة الموعد', 'تم حفظ الموعد في جدول الخدمة.');
    } catch (error) {
      Alert.alert('تعذر إضافة الموعد', error.message || 'حاولي مرة أخرى.');
    } finally { setBusy(false); }
  }

  if (loading) {
    return <View style={styles.card}><ActivityIndicator color={C.burgundy} /></View>;
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>بوابة مقدمي الخدمات</Text>
      <Text style={styles.intro}>أديري نشاطك وخدماتك ومواعيدك من VILORA.</Text>

      {!account ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>انضمي إلى VILORA</Text>
          <Text style={styles.muted}>قدّمي بيانات نشاطك في إحدى مدن القصيم. ستراجع الإدارة الطلب قبل تفعيل الحساب.</Text>
          <Input label="اسم النشاط التجاري" value={businessName} onChangeText={setBusinessName} placeholder="اسم المنشأة أو النشاط" />
          <Input label="المدينة" value={city} onChangeText={setCity} placeholder="بريدة، عنيزة، الرس..." />
          <Button title="إرسال طلب الانضمام" onPress={submitApplication} loading={busy} />
        </View>
      ) : (
        <>
          <View style={styles.statusBox}>
            <Text style={styles.business}>{account.business_name}</Text>
            <Text style={styles.muted}>المدينة: {account.city}</Text>
            <Text style={[styles.status, { color: account.status === 'approved' ? C.success : C.warning }]}>
              {account.status === 'approved' ? 'الحساب معتمد' :
                account.status === 'rejected' ? 'الطلب مرفوض - تواصلي مع الإدارة' :
                account.status === 'suspended' ? 'الحساب موقوف - تواصلي مع الإدارة' :
                'طلبك قيد مراجعة الإدارة'}
            </Text>
          </View>

          {account.status === 'approved' ? (
            <>
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>إضافة خدمة جديدة</Text>
                <Input label="اسم الخدمة" value={serviceName} onChangeText={setServiceName} placeholder="مثلاً: تنسيق طاولة استقبال" />
                <Input label="التصنيف" value={category} onChangeText={setCategory} placeholder="الديكور، الضيافة، التصوير..." />
                <Input label="وصف الخدمة" value={description} onChangeText={setDescription} placeholder="تفاصيل ما يتضمنه العرض" multiline />
                <Input label="السعر الأساسي (ر.س)" value={price} onChangeText={setPrice} placeholder="0.00" keyboardType="decimal-pad" />
                <Button title="حفظ الخدمة للمراجعة" onPress={submitService} loading={busy} />
              </View>

              <View style={styles.section}>
                <View style={styles.headingRow}>
                  <Text style={styles.sectionTitle}>خدمات نشاطك</Text>
                  <TouchableOpacity onPress={load} disabled={busy}><Text style={styles.refresh}>تحديث</Text></TouchableOpacity>
                </View>
                {services.length === 0 ? <Text style={styles.muted}>لم تضيفي خدمات بعد.</Text> :
                  services.map(item => (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => { setSelectedService(item); loadSlots(item.id); }}
                      style={[styles.service, selectedService?.id === item.id && styles.selected]}
                    >
                      <Text style={styles.serviceName}>{item.name}</Text>
                      <Text style={styles.muted}>{item.category} · {Number(item.base_price).toLocaleString('en-US')} ر.س</Text>
                      <Text style={[styles.status, { color: item.is_published ? C.success : C.warning }]}>
                        {item.is_published ? 'منشورة للعملاء' : 'بانتظار اعتماد/نشر الإدارة'}
                      </Text>
                    </TouchableOpacity>
                  ))
                }
              </View>

              {selectedService && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>إدارة مواعيد: {selectedService.name}</Text>
                  <Input label="بداية الموعد" value={slotStart} onChangeText={setSlotStart} placeholder="2027-01-15T17:00:00" />
                  <Input label="نهاية الموعد" value={slotEnd} onChangeText={setSlotEnd} placeholder="2027-01-15T20:00:00" />
                  <Input label="السعة" value={capacity} onChangeText={setCapacity} placeholder="1" keyboardType="number-pad" />
                  <Button title="إضافة موعد" onPress={submitSlot} loading={busy} />
                  <Text style={styles.sectionTitle}>المواعيد المسجلة</Text>
                  {slots.length === 0 ? <Text style={styles.muted}>لا توجد مواعيد لهذه الخدمة.</Text> :
                    slots.map(slot => (
                      <View key={slot.id} style={styles.slot}>
                        <Text style={styles.detail}>{localDateTime(slot.starts_at)} — {localDateTime(slot.ends_at)}</Text>
                        <Text style={styles.muted}>السعة: {slot.reserved_count}/{slot.capacity} · {slot.status === 'open' ? 'مفتوح' : 'مغلق'}</Text>
                        <TouchableOpacity onPress={() => toggleSlot(slot)} disabled={busy} style={styles.slotAction}>
                          <Text style={styles.slotActionText}>{slot.status === 'open' ? 'إغلاق الموعد' : 'إعادة فتح الموعد'}</Text>
                        </TouchableOpacity>
                      </View>
                    ))
                  }
                </View>
              )}
            </>
          ) : (
            <View style={styles.notice}>
              <Text style={styles.muted}>ستُفتح إدارة الخدمات والمواعيد بعد اعتماد طلبك من فريق VILORA.</Text>
            </View>
          )}
          <Button title="تحديث حالة الحساب" onPress={load} loading={busy} secondary />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.white, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: C.line, marginTop: 18 },
  title: { color: C.wine, fontSize: 21, fontWeight: '900', textAlign: 'right' },
  intro: { color: C.muted, textAlign: 'right', lineHeight: 23, marginTop: 8 },
  section: { marginTop: 20, paddingTop: 15, borderTopWidth: 1, borderTopColor: C.line },
  sectionTitle: { color: C.wine, fontSize: 17, fontWeight: '900', textAlign: 'right', marginBottom: 8 },
  field: { marginTop: 12 },
  label: { color: C.wine, fontWeight: '700', textAlign: 'right', marginBottom: 7 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 13, color: C.ink, backgroundColor: C.ivory, fontSize: 14 },
  multiline: { minHeight: 78, textAlignVertical: 'top' },
  button: { backgroundColor: C.burgundy, borderRadius: 11, padding: 15, alignItems: 'center', marginTop: 14 },
  buttonText: { color: C.white, fontWeight: '900' },
  secondary: { backgroundColor: C.ivory, borderWidth: 1, borderColor: C.gold },
  secondaryText: { color: C.burgundy },
  disabled: { opacity: 0.55 },
  statusBox: { backgroundColor: C.ivory, borderWidth: 1, borderColor: C.gold, borderRadius: 13, padding: 14, marginTop: 14 },
  business: { color: C.wine, fontSize: 17, fontWeight: '900', textAlign: 'right' },
  status: { textAlign: 'right', fontWeight: '900', marginTop: 8 },
  muted: { color: C.muted, textAlign: 'right', lineHeight: 22, marginTop: 5 },
  notice: { backgroundColor: C.ivory, padding: 14, borderRadius: 12, marginTop: 14 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refresh: { color: C.burgundy, fontWeight: '800' },
  service: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 13, marginTop: 9 },
  selected: { borderColor: C.burgundy, borderWidth: 2 },
  serviceName: { color: C.wine, fontWeight: '900', textAlign: 'right' },
  slot: { padding: 11, borderRadius: 10, backgroundColor: C.ivory, marginTop: 8 },
  slotAction: { alignSelf: 'flex-end', borderWidth: 1, borderColor: C.burgundy, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10, marginTop: 8 },
  slotActionText: { color: C.burgundy, fontWeight: '800', fontSize: 12 },
  detail: { color: C.ink, textAlign: 'right', lineHeight: 22 }
});
