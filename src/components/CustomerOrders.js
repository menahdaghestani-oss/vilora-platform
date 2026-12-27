import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { cancelMyOrder, getMyOrders, uploadPaymentReceipt } from '../services/orderService';

const C = {
  wine: '#451426',
  burgundy: '#681D35',
  gold: '#D2B78D',
  ivory: '#FAF6EF',
  white: '#FFFFFF',
  ink: '#292126',
  muted: '#8D8183',
  line: '#E9DED7',
  success: '#397A5A',
  warning: '#B7791F'
};

const STATUS = {
  new: 'طلب جديد',
  pending_review: 'بانتظار مراجعة الإدارة',
  confirmed: 'مؤكد',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  cancelled: 'ملغي'
};

function money(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString('en-US')} ر.س` : 'يحدد لاحقاً';
}

function dateLabel(value) {
  if (!value) return 'غير محدد';
  const parsed = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Riyadh'
  });
}

export default function CustomerOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);
  const [uploadingId, setUploadingId] = useState(null);

  const loadOrders = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);

    try {
      const rows = await getMyOrders();
      setOrders(rows);
    } catch (error) {
      Alert.alert('تعذر تحميل طلباتك', error.message || 'حاولي مرة أخرى.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  async function chooseAndUploadReceipt(order) {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('إذن الصور مطلوب', 'اسمحي لـ VILORA بالوصول إلى الصور لاختيار صورة إيصال التحويل.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 0.85,
        exif: false
      });
      if (result.canceled || !result.assets?.length) return;

      setUploadingId(order.id);
      await uploadPaymentReceipt(order.id, result.assets[0]);
      await loadOrders(true);
      Alert.alert(
        'تم رفع الإيصال بأمان',
        'وصلت صورة الإيصال إلى ملف الحجز الخاص بك، وبدأت مهلة مراجعة الإدارة البالغة 24 ساعة. سيصبح الحجز مؤكداً بعد التحقق من التحويل.'
      );
    } catch (error) {
      Alert.alert('تعذر رفع الإيصال', error.message || 'حاولي مرة أخرى.');
    } finally {
      setUploadingId(null);
    }
  }

  function confirmCancellation(order) {
    Alert.alert(
      'تأكيد إلغاء الطلب',
      'سيتم إلغاء الحجز دون استرداد أي مبالغ مدفوعة، وفق شروط VILORA. هل تريدين المتابعة؟',
      [
        { text: 'رجوع', style: 'cancel' },
        {
          text: 'إلغاء الطلب',
          style: 'destructive',
          onPress: async () => {
            setCancellingId(order.id);
            try {
              await cancelMyOrder(order.id, 'Cancelled by customer');
              Alert.alert('تم الإلغاء', 'تم إلغاء الطلب وتحديث حالة الحجز.');
              await loadOrders(true);
            } catch (error) {
              Alert.alert('تعذر الإلغاء', error.message || 'حاولي مرة أخرى.');
            } finally {
              setCancellingId(null);
            }
          }
        }
      ]
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headingRow}>
        <Text style={styles.title}>طلباتي وحجوزاتي</Text>
        <TouchableOpacity onPress={() => loadOrders(true)} disabled={refreshing || loading}>
          <Text style={styles.refresh}>{refreshing ? 'جارٍ التحديث...' : 'تحديث'}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.intro}>تابعي حالة طلباتك وتفاصيل مناسباتك من مكان واحد.</Text>

      {loading ? (
        <ActivityIndicator color={C.burgundy} style={styles.loader} />
      ) : orders.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>ما عندك طلبات حتى الآن</Text>
          <Text style={styles.muted}>بعد إرسال أول طلب حجز، ستظهر تفاصيله وحالته هنا.</Text>
        </View>
      ) : (
        orders.map(order => {
          const canCancel = ['new', 'pending_review', 'confirmed', 'in_progress'].includes(order.status);
          const statusColor = order.status === 'confirmed' || order.status === 'completed'
            ? C.success
            : order.status === 'cancelled'
              ? C.muted
              : C.warning;

          return (
            <View key={order.id} style={styles.order}>
              <View style={styles.orderTop}>
                <Text style={[styles.status, { color: statusColor }]}>
                  {STATUS[order.status] || order.status}
                </Text>
                <Text style={styles.event}>{order.event_type || 'مناسبة'}</Text>
              </View>
              <Text style={styles.detail}>التاريخ: {dateLabel(order.event_date)}</Text>
              <Text style={styles.detail}>الموقع: {[order.city, order.neighborhood].filter(Boolean).join(' - ') || 'غير محدد'}</Text>
              <Text style={styles.detail}>عدد الضيوف: {Number(order.guest_count || 0).toLocaleString('en-US')}</Text>
              <Text style={styles.amount}>الإجمالي المبدئي: {money(order.subtotal)}</Text>
              {order.hold_status === 'awaiting_deposit' && (
                <View style={styles.receiptBox}>
                  <Text style={styles.receiptTitle}>إيصال تحويل العربون · المطلوب {money(order.deposit)}</Text>
                  <Text style={styles.receiptHint}>ارفعي صورة واضحة للإيصال (JPG أو PNG أو WEBP أو HEIC، حتى 5 ميغابايت). لن يصبح الحجز مؤكداً إلا بعد مراجعة الإدارة.</Text>
                  <Text style={styles.receiptHint}>تنتهي مهلة دفع العربون: {order.hold_expires_at ? new Date(order.hold_expires_at).toLocaleString('ar-SA', { timeZone:'Asia/Riyadh' }) : 'حسب تفاصيل الحجز'}</Text>
                  <TouchableOpacity
                    style={styles.uploadButton}
                    disabled={uploadingId === order.id}
                    onPress={() => chooseAndUploadReceipt(order)}
                  >
                    {uploadingId === order.id
                      ? <ActivityIndicator color={C.white}/>
                      : <Text style={styles.uploadText}>اختيار صورة الإيصال ورفعها</Text>}
                  </TouchableOpacity>
                </View>
              )}
              {order.hold_status === 'expired' && order.status !== 'cancelled' && (
                <View style={styles.receiptBox}>
                  <Text style={styles.receiptTitle}>انتهت مهلة دفع العربون</Text>
                  <Text style={styles.receiptHint}>انتهت مهلة الـ12 ساعة ولم يعد رفع الإيصال متاحاً لهذا الطلب. ستراجع الإدارة توفر الموعد قبل إصدار مهلة دفع جديدة؛ لا تحوّلي مبلغاً جديداً قبل استلام تأكيد منها.</Text>
                </View>
              )}
              {order.hold_status === 'receipt_submitted' && (
                <View style={styles.receiptBox}>
                  <Text style={styles.receiptTitle}>الإيصال قيد مراجعة الإدارة</Text>
                  <Text style={styles.receiptHint}>تم تسجيل استلام الإيصال بنجاح. لن يتأكد الحجز قبل مطابقة التحويل البنكي.</Text>
                  <Text style={styles.receiptHint}>آخر موعد للمراجعة: {order.review_deadline_at ? new Date(order.review_deadline_at).toLocaleString('ar-SA', { timeZone:'Asia/Riyadh' }) : 'خلال 24 ساعة من استلام الإيصال'}</Text>
                </View>
              )}
              {order.hold_status === 'verified' && (
                <Text style={styles.receiptHint}>تم التحقق من العربون وتأكيد الحجز بنجاح.</Text>
              )}
              <Text style={styles.id}>رقم الطلب: {order.id}</Text>
              {canCancel && (
                <TouchableOpacity
                  style={styles.cancelButton}
                  disabled={cancellingId === order.id}
                  onPress={() => confirmCancellation(order)}
                >
                  {cancellingId === order.id
                    ? <ActivityIndicator color={C.burgundy} />
                    : <Text style={styles.cancelText}>إلغاء الطلب</Text>}
                </TouchableOpacity>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.white,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: C.line,
    marginTop: 18
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  title: {
    color: C.wine,
    fontSize: 21,
    fontWeight: '900',
    textAlign: 'right'
  },
  refresh: { color: C.burgundy, fontWeight: '800' },
  intro: { color: C.muted, textAlign: 'right', lineHeight: 23, marginTop: 8 },
  loader: { marginVertical: 22 },
  empty: {
    backgroundColor: C.ivory,
    borderRadius: 13,
    padding: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: C.line
  },
  emptyTitle: { color: C.wine, fontWeight: '900', textAlign: 'right' },
  muted: { color: C.muted, textAlign: 'right', lineHeight: 22, marginTop: 6 },
  order: {
    backgroundColor: C.ivory,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
    padding: 15,
    marginTop: 12
  },
  orderTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  event: { color: C.wine, fontSize: 16, fontWeight: '900', textAlign: 'right' },
  status: { fontWeight: '900', fontSize: 12 },
  detail: { color: C.ink, textAlign: 'right', marginTop: 8, lineHeight: 21 },
  amount: { color: C.burgundy, fontWeight: '900', textAlign: 'right', marginTop: 10 },
  id: { color: C.muted, fontSize: 10, textAlign: 'right', marginTop: 7 },
  receiptBox: {
    backgroundColor: '#F3EBDD',
    borderRadius: 12,
    padding: 13,
    marginTop: 12,
    borderWidth: 1,
    borderColor: C.gold
  },
  receiptTitle: { color: C.wine, fontWeight: '900', textAlign: 'right' },
  receiptHint: { color: C.muted, textAlign: 'right', marginTop: 7, lineHeight: 20, fontSize: 12 },
  uploadButton: {
    backgroundColor: C.burgundy,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
    marginTop: 10,
    alignItems: 'center',
    minHeight: 42
  },
  uploadText: { color: C.white, fontWeight: '900' },
  cancelButton: {
    alignSelf: 'flex-end',
    borderWidth: 1,
    borderColor: C.burgundy,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 14,
    marginTop: 12,
    minWidth: 110,
    alignItems: 'center'
  },
  cancelText: { color: C.burgundy, fontWeight: '800' }
});
