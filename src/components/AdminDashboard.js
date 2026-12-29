import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getAdminOverview, reviewProvider, reviewService, verifyDepositTransfer, completeAdminOrder, registerDepositReceipt, getDepositReceiptUrl, setOrderDeposit, verifyBalanceTransfer } from '../services/adminOrderService';

const C = { wine:'#451426', burgundy:'#681D35', gold:'#D2B78D', ivory:'#FAF6EF', white:'#FFFFFF', ink:'#292126', muted:'#8D8183', line:'#E9DED7', success:'#397A5A', warning:'#B7791F' };

function Action({ title, onPress, secondary, disabled }) {
  return <TouchableOpacity onPress={onPress} disabled={disabled} style={[styles.action, secondary && styles.secondary, disabled && { opacity:0.5 }]}><Text style={[styles.actionText, secondary && styles.secondaryText]}>{title}</Text></TouchableOpacity>;
}
function Field({ label, value, onChangeText, placeholder, keyboardType }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={C.muted} keyboardType={keyboardType || 'default'} autoCapitalize="none" textAlign="right" style={styles.input}/></View>;
}
function dateLabel(value) {
  if (!value) return 'غير مسجل';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('ar-SA', { timeZone:'Asia/Riyadh', dateStyle:'medium', timeStyle:'short' });
}
function money(value) { const n=Number(value); return Number.isFinite(n) ? n.toLocaleString('en-US')+' ر.س' : '—'; }

export default function AdminDashboard() {
  const [data,setData] = useState({ providers:[], services:[], orders:[], activeOrders:[], customers:[] });
  const [loading,setLoading] = useState(true);
  const [authorized,setAuthorized] = useState(false);
  const [busyId,setBusyId] = useState(null);
  const [reference,setReference] = useState({});
  const [transferAt,setTransferAt] = useState({});
  const [receiptAt,setReceiptAt] = useState({});
  const [depositAmount,setDepositAmount] = useState({});
  const [balanceAmount,setBalanceAmount] = useState({});
  const [balanceReference,setBalanceReference] = useState({});
  const [balanceTransferAt,setBalanceTransferAt] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await getAdminOverview();
      setAuthorized(true);
      setData(overview);
    } catch(error) {
      setAuthorized(false);
      const silentAccessMessages = [
        'هذه الخدمة مخصصة لإدارة VILORA فقط.',
        'سجّلي الدخول أولاً.'
      ];
      if (!silentAccessMessages.includes(error.message)) {
        Alert.alert('لوحة الإدارة', error.message || 'تعذر تحميل البيانات.');
      }
    }
    finally { setLoading(false); }
  },[]);
  useEffect(() => { load(); },[load]);

  async function providerAction(provider,status) {
    const labels={approved:'اعتماد',rejected:'رفض',suspended:'إيقاف'};
    Alert.alert(labels[status]+' مقدم الخدمة', 'هل تريدين '+labels[status]+' «'+provider.business_name+'»؟', [
      {text:'رجوع',style:'cancel'},
      {text:labels[status],style:status==='approved'?'default':'destructive',onPress:async()=>{
        setBusyId(provider.id);
        try { await reviewProvider(provider.id,status); await load(); Alert.alert('تم التحديث','تم تحديث حالة مقدم الخدمة.'); }
        catch(error){Alert.alert('تعذر التنفيذ',error.message);}
        finally{setBusyId(null);}
      }}
    ]);
  }

  async function serviceAction(service,publish) {
    setBusyId(service.id);
    try { await reviewService(service.id,publish); await load(); Alert.alert('تم التحديث',publish?'تم نشر الخدمة للعملاء.':'تم إلغاء نشر الخدمة.'); }
    catch(error){Alert.alert('تعذر التنفيذ',error.message);}
    finally{setBusyId(null);}
  }

  async function completeOrder(order) {
    Alert.alert('إكمال الطلب', 'سيتم فحص الدفعات المسجلة. إذا كان كامل المبلغ مسدداً، سيُغلق الطلب وتُضاف نقاط الولاء المستحقة. هل تريدين المتابعة؟', [
      {text:'رجوع',style:'cancel'},
      {text:'تأكيد الإكمال',onPress:async()=>{
        setBusyId(order.id);
        try {
          const result=await completeAdminOrder(order.id);
          await load();
          Alert.alert('اكتمل الطلب', 'تم إكمال الطلب وإضافة '+(result.points_awarded||0)+' نقطة ولاء.');
        } catch(error) { Alert.alert('لم يكتمل الطلب',error.message); }
        finally { setBusyId(null); }
      }}
    ]);
  }

  async function recordBalanceTransfer(order) {
    const amount=String(balanceAmount[order.id]||'').trim();
    const ref=String(balanceReference[order.id]||'').trim();
    const at=String(balanceTransferAt[order.id]||'').trim();
    if(!amount || !Number.isFinite(Number(amount)) || Number(amount)<=0 || Number(amount)>Number(order.outstanding_balance)) {
      Alert.alert('مبلغ الدفعة غير صحيح','أدخلي مبلغاً أكبر من صفر ولا يتجاوز الرصيد المتبقي '+money(order.outstanding_balance)+'.');
      return;
    }
    if(!ref || !at) {
      Alert.alert('بيانات التحويل ناقصة','أدخلي مرجع التحويل ووقت التحويل الفعلي بعد مراجعة كشف البنك.');
      return;
    }
    Alert.alert('تسجيل دفعة الرصيد','سيتم تسجيل '+money(amount)+' كدفعة بنكية موثقة لهذا الحجز.',[
      {text:'رجوع',style:'cancel'},
      {text:'تأكيد تسجيل الدفعة',onPress:async()=>{
        setBusyId(order.id);
        try {
          await verifyBalanceTransfer({orderId:order.id,amount,reference:ref,transferAt:at});
          await load();
          Alert.alert('تم تسجيل الدفعة','تم تحديث الرصيد المتبقي للحجز.');
        } catch(error) { Alert.alert('تعذر تسجيل الدفعة',error.message); }
        finally { setBusyId(null); }
      }}
    ]);
  }

  async function requestDeposit(order) {
    const amount=String(depositAmount[order.id]||'').trim();
    if(!amount || !Number.isFinite(Number(amount)) || Number(amount)<=0 || Number(amount)>Number(order.subtotal)) {
      Alert.alert('مبلغ العربون غير صحيح','أدخلي مبلغاً أكبر من صفر ولا يتجاوز إجمالي الطلب.');
      return;
    }
    Alert.alert('تحديد العربون وحجز الموعد', 'سيتم تثبيت السعة وبدء مهلة 12 ساعة لدفع العربون بقيمة '+money(amount)+'.', [
      {text:'رجوع',style:'cancel'},
      {text:'تأكيد وبدء المهلة',onPress:async()=>{
        setBusyId(order.id);
        try {
          const result=await setOrderDeposit(order.id,amount);
          await load();
          Alert.alert('تم تحديد العربون', 'تم تثبيت السعة حتى '+dateLabel(result.hold_expires_at)+'، ويمكن للعميل رفع الإيصال.');
        } catch(error) { Alert.alert('تعذر تحديد العربون',error.message); }
        finally { setBusyId(null); }
      }}
    ]);
  }

  async function openReceipt(order) {
    setBusyId(order.id);
    try {
      const url = await getDepositReceiptUrl(order);
      await Linking.openURL(url);
    } catch(error) {
      Alert.alert('تعذر فتح الإيصال', error.message);
    } finally {
      setBusyId(null);
    }
  }

  async function registerReceipt(order) {
    const at=String(receiptAt[order.id]||'').trim();
    if(!at) { Alert.alert('وقت الاستلام مطلوب','أدخلي وقت وصول الإيصال الفعلي عبر واتساب.'); return; }
    Alert.alert('تسجيل استلام الإيصال','سيبدأ النظام مهلة مراجعة الإدارة البالغة 24 ساعة من الوقت المدخل. تأكدي أنه وقت وصول الإيصال فعلياً.',[
      {text:'رجوع',style:'cancel'},
      {text:'تسجيل الإيصال',onPress:async()=>{
        setBusyId(order.id);
        try {
          await registerDepositReceipt({orderId:order.id,receiptReceivedAt:at});
          await load();
          Alert.alert('تم التسجيل','تم تسجيل الإيصال وبدء مهلة المراجعة.');
        } catch(error) { Alert.alert('تعذر التسجيل',error.message); }
        finally { setBusyId(null); }
      }}
    ]);
  }

  async function verify(order) {
    const ref=String(reference[order.id]||'').trim();
    const at=String(transferAt[order.id]||'').trim();
    if(!ref || !at) { Alert.alert('بيانات التحويل ناقصة','أدخلي رقم مرجع التحويل وتاريخه ووقته بعد مراجعة الإيصال.'); return; }
    Alert.alert('تأكيد التحويل البنكي','تأكدي من مطابقة الإيصال والمبلغ '+money(order.deposit)+' ورقم المرجع. عند التأكيد سيصبح الحجز مؤكداً.',[
      {text:'مراجعة لاحقاً',style:'cancel'},
      {text:'تأكيد التحويل',onPress:async()=>{
        setBusyId(order.id);
        try {
          await verifyDepositTransfer({orderId:order.id,amount:order.deposit,reference:ref,transferAt:at});
          await load();
          Alert.alert('تم تأكيد الحجز','تم تسجيل التحويل وتأكيد الحجز بنجاح.');
        } catch(error){Alert.alert('لم يتم التأكيد',error.message);}
        finally{setBusyId(null);}
      }}
    ]);
  }

  if(!authorized && !loading) return null;
  if(loading) return <View style={styles.card}><ActivityIndicator color={C.burgundy}/><Text style={styles.muted}>جارٍ تحميل لوحة الإدارة...</Text></View>;

  return <View style={styles.card}>
    <View style={styles.header}><Text style={styles.title}>إدارة VILORA</Text><Action title="تحديث" secondary onPress={load}/></View>
    <Text style={styles.intro}>مراجعة مقدمي الخدمات والخدمات والتحويلات البنكية.</Text>
    <View style={styles.stats}>
      <View style={styles.stat}><Text style={styles.statNumber}>{data.providers.filter(x=>x.status==='pending').length}</Text><Text style={styles.statLabel}>طلبات انضمام</Text></View>
      <View style={styles.stat}><Text style={styles.statNumber}>{data.services.length}</Text><Text style={styles.statLabel}>خدمات غير منشورة</Text></View>
      <View style={styles.stat}><Text style={styles.statNumber}>{data.orders.filter(x=>x.hold_status==='receipt_submitted').length}</Text><Text style={styles.statLabel}>إيصالات للتحقق</Text></View>
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>العملاء وبيانات التواصل</Text>
      {data.customers.length===0 ? <Text style={styles.muted}>لا يوجد عملاء مسجلون بعد.</Text> :
        data.customers.map(customer=><View key={customer.id} style={styles.compact}>
          <Text style={styles.itemTitle}>{customer.full_name || 'عميل VILORA'}</Text>
          <Text style={styles.detail}>الجوال: {customer.phone || 'غير مسجل'}</Text>
          <Text style={styles.detail}>البريد: {customer.email || 'غير مضاف'}</Text>
          <Text style={styles.detail}>تاريخ التسجيل: {dateLabel(customer.created_at)}</Text>
          {!!customer.phone ? <Action title="مراسلة العميل عبر واتساب" secondary onPress={()=>Linking.openURL('https://wa.me/'+String(customer.phone).replace(/[^0-9]/g,'').replace(/^0/,'966'))}/> : null}
        </View>)}
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>طلبات مقدمي الخدمات</Text>
      {data.providers.filter(x=>x.status==='pending').length===0 ? <Text style={styles.muted}>لا توجد طلبات انضمام معلقة.</Text> :
        data.providers.filter(x=>x.status==='pending').map(item=><View key={item.id} style={styles.item}>
          <Text style={styles.itemTitle}>{item.business_name}</Text>
          <Text style={styles.detail}>المدينة: {item.city}</Text>
          <Text style={styles.detail}>تاريخ الطلب: {dateLabel(item.created_at)}</Text>
          <Text style={styles.detail}>المستندات المرفقة: {Array.isArray(item.documents)?item.documents.length:0}</Text>
          <View style={styles.actions}><Action title="اعتماد" onPress={()=>providerAction(item,'approved')} disabled={!!busyId}/><Action title="رفض" secondary onPress={()=>providerAction(item,'rejected')} disabled={!!busyId}/></View>
        </View>)}
      <Text style={styles.sectionTitle}>مقدمو الخدمات المعتمدون</Text>
      {data.providers.filter(x=>x.status==='approved').map(item=><View key={item.id} style={styles.compact}>
        <Text style={styles.itemTitle}>{item.business_name}</Text><Text style={styles.detail}>{item.city}</Text>
        <Action title="إيقاف الحساب" secondary onPress={()=>providerAction(item,'suspended')} disabled={!!busyId}/>
      </View>)}
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>مراجعة الخدمات ونشرها</Text>
      {data.services.length===0 ? <Text style={styles.muted}>لا توجد خدمات بانتظار النشر.</Text> :
        data.services.map(item=><View key={item.id} style={styles.item}>
          <Text style={styles.itemTitle}>{item.name}</Text>
          <Text style={styles.detail}>{item.category} · {item.city}</Text>
          <Text style={styles.detail}>السعر الأساسي: {money(item.base_price)}</Text>
          <Text style={styles.detail}>{item.description || 'لا يوجد وصف.'}</Text>
          <View style={styles.actions}><Action title="نشر الخدمة" onPress={()=>serviceAction(item,true)} disabled={!!busyId}/><Action title="إبقاء مخفية" secondary onPress={()=>serviceAction(item,false)} disabled={!!busyId}/></View>
        </View>)}
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>الحجوزات المؤكدة وقيد التنفيذ</Text>
      {data.activeOrders.length===0 ? <Text style={styles.muted}>لا توجد حجوزات نشطة حالياً.</Text> :
        data.activeOrders.map(order=><View key={order.id} style={styles.item}>
          <Text style={styles.itemTitle}>{order.customer_name} · {order.event_type}</Text>
          <Text style={styles.detail}>رقم الطلب: {order.id}</Text>
          <Text style={styles.detail}>التاريخ: {dateLabel(order.event_date)} · {order.city}</Text>
          <Text style={styles.detail}>الإجمالي: {money(order.subtotal)} · الحالة: {order.status==='confirmed'?'مؤكد':'قيد التنفيذ'}</Text>
          <Text style={styles.detail}>المدفوع الموثق: {money(order.verified_paid)} · المتبقي: {money(order.outstanding_balance)}</Text>
          {order.outstanding_balance > 0.009 ? <>
            <Field label="مبلغ الدفعة المتبقية" value={balanceAmount[order.id]||''} onChangeText={v=>setBalanceAmount(prev=>({...prev,[order.id]:v}))} placeholder={String(order.outstanding_balance)} keyboardType="decimal-pad"/>
            <Field label="مرجع التحويل البنكي" value={balanceReference[order.id]||''} onChangeText={v=>setBalanceReference(prev=>({...prev,[order.id]:v}))} placeholder="رقم العملية البنكية"/>
            <Field label="وقت التحويل الفعلي (ISO)" value={balanceTransferAt[order.id]||''} onChangeText={v=>setBalanceTransferAt(prev=>({...prev,[order.id]:v}))} placeholder="2026-12-27T12:30:00+03:00"/>
            <Action title="تسجيل دفعة الرصيد" onPress={()=>recordBalanceTransfer(order)} disabled={!!busyId}/>
          </> : <Text style={styles.note}>تم سداد كامل المبلغ وفق الدفعات الموثقة.</Text>}
          <Action title="إكمال الطلب وإضافة نقاط الولاء" onPress={()=>completeOrder(order)} disabled={!!busyId || order.outstanding_balance > 0.009}/>
        </View>)}
      <Text style={styles.note}>تُحسب الدفعات من سجل التحويلات الموثقة فقط. لا يتاح إكمال الطلب قبل سداد الرصيد كاملاً؛ بعدها تُحتسب نقطة لكل 15 ريالاً مدفوعاً مرة واحدة فقط.</Text>
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>الطلبات الجديدة وتحديد العربون</Text>
      {data.orders.filter(x=>x.hold_status==='none').length===0 ? <Text style={styles.muted}>لا توجد طلبات جديدة بانتظار تحديد العربون.</Text> :
        data.orders.filter(x=>x.hold_status==='none').map(order=><View key={order.id} style={styles.item}>
          <Text style={styles.itemTitle}>{order.customer_name} · {order.event_type}</Text>
          <Text style={styles.detail}>رقم الطلب: {order.id}</Text>
          <Text style={styles.detail}>التاريخ: {dateLabel(order.event_date)} · {order.city}</Text>
          <Text style={styles.detail}>الإجمالي: {money(order.subtotal)} · الضيوف: {order.guest_count}</Text>
          <Field label="مبلغ العربون بالريال السعودي" value={depositAmount[order.id]||''} onChangeText={v=>setDepositAmount(prev=>({...prev,[order.id]:v}))} placeholder="مثلاً 500" keyboardType="decimal-pad"/>
          <Action title="تحديد العربون وتثبيت الموعد 12 ساعة" onPress={()=>requestDeposit(order)} disabled={!!busyId}/>
        </View>)}
      <Text style={styles.note}>بعد تحديد العربون، يثبّت النظام سعة المواعيد المختارة ويبدأ عدّاد 12 ساعة للعميل. لا يُرسل طلب دفع قبل تثبيت السعة.</Text>
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>تسجيل إيصال وصل عبر واتساب</Text>
      {data.orders.filter(x=>x.hold_status==='awaiting_deposit').length===0 ? <Text style={styles.muted}>لا توجد حجوزات تنتظر إيصال العربون حالياً.</Text> :
        data.orders.filter(x=>x.hold_status==='awaiting_deposit').map(order=><View key={order.id} style={styles.item}>
          <Text style={styles.itemTitle}>{order.customer_name} · {order.event_type}</Text>
          <Text style={styles.detail}>رقم الطلب: {order.id}</Text>
          <Text style={styles.detail}>الهاتف: {order.customer_phone} · العربون: {money(order.deposit)}</Text>
          <Text style={styles.detail}>بداية المهلة: {dateLabel(order.hold_started_at)}</Text>
          <Text style={styles.detail}>نهاية مهلة دفع العربون: {dateLabel(order.hold_expires_at)}</Text>
          <Field label="وقت وصول الإيصال عبر واتساب" value={receiptAt[order.id]||''} onChangeText={v=>setReceiptAt(prev=>({...prev,[order.id]:v}))} placeholder="2026-12-27T12:30:00+03:00"/>
          <Action title="تسجيل الإيصال وبدء مهلة 24 ساعة" onPress={()=>registerReceipt(order)} disabled={!!busyId}/>
        </View>)}
      <Text style={styles.note}>سجّلي وقت وصول الرسالة الفعلي، وليس وقت إدخالها في اللوحة. قاعدة البيانات ترفض الإيصال إذا وصل بعد انتهاء مهلة العربون البالغة 12 ساعة.</Text>
    </View>

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>التحقق من إيصالات العربون</Text>
      {data.orders.filter(x=>x.hold_status==='receipt_submitted').length===0 ? <Text style={styles.muted}>لا توجد إيصالات مسجلة تنتظر التحقق حالياً.</Text> :
        data.orders.filter(x=>x.hold_status==='receipt_submitted').map(order=><View key={order.id} style={styles.item}>
          <Text style={styles.itemTitle}>{order.customer_name} · {order.event_type}</Text>
          <Text style={styles.detail}>رقم الطلب: {order.id}</Text>
          <Text style={styles.detail}>الهاتف: {order.customer_phone}</Text>
          <Text style={styles.detail}>المناسبة: {dateLabel(order.event_date)}</Text>
          <Text style={styles.detail}>العربون المطلوب: {money(order.deposit)}</Text>
          <Text style={styles.detail}>استلام الإيصال: {dateLabel(order.receipt_received_at)}</Text>
          <Text style={styles.detail}>آخر مهلة للمراجعة: {dateLabel(order.review_deadline_at)}</Text>
          <Action title="فتح صورة الإيصال المرفوعة بشكل آمن" secondary onPress={()=>openReceipt(order)} disabled={!!busyId}/>
          <Field label="مرجع التحويل البنكي" value={reference[order.id]||''} onChangeText={v=>setReference(prev=>({...prev,[order.id]:v}))} placeholder="رقم العملية البنكية"/>
          <Field label="وقت التحويل (ISO)" value={transferAt[order.id]||''} onChangeText={v=>setTransferAt(prev=>({...prev,[order.id]:v}))} placeholder="2026-12-27T12:30:00+03:00"/>
          <Action title="تحقق من التحويل وأكد الحجز" onPress={()=>verify(order)} disabled={!!busyId}/>
        </View>)}
    </View>
    <Text style={styles.note}>تنبيه: مراجعة الإيصال والتحقق من التحويل تتم يدوياً من الإدارة. يمكن فتح صورة الإيصال الخاصة بالحجز عبر رابط مؤقت وآمن؛ التحقق من التحويل ما زال يدوياً ولا توجد وصلة مباشرة بالبنك.</Text>
  </View>;
}

const styles=StyleSheet.create({
 card:{backgroundColor:C.white,borderRadius:20,padding:18,borderWidth:1,borderColor:C.line,marginTop:18},
 header:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
 title:{fontSize:22,fontWeight:'900',color:C.wine,textAlign:'right'},intro:{color:C.muted,textAlign:'right',lineHeight:23,marginTop:8},
 stats:{flexDirection:'row',gap:8,marginTop:16},stat:{flex:1,backgroundColor:C.ivory,borderRadius:12,padding:10,alignItems:'center',borderWidth:1,borderColor:C.line},
 statNumber:{fontSize:22,fontWeight:'900',color:C.burgundy},statLabel:{fontSize:10,color:C.muted,textAlign:'center',marginTop:4},
 section:{borderTopWidth:1,borderTopColor:C.line,marginTop:20,paddingTop:16},sectionTitle:{fontSize:17,fontWeight:'900',color:C.wine,textAlign:'right',marginBottom:10,marginTop:5},
 item:{backgroundColor:C.ivory,borderWidth:1,borderColor:C.line,borderRadius:13,padding:13,marginTop:9},compact:{padding:12,borderBottomWidth:1,borderColor:C.line},
 itemTitle:{fontWeight:'900',fontSize:15,color:C.wine,textAlign:'right'},detail:{color:C.ink,textAlign:'right',lineHeight:21,marginTop:6},muted:{color:C.muted,textAlign:'right',lineHeight:22,marginTop:6},
 actions:{flexDirection:'row',justifyContent:'flex-end',gap:8,marginTop:12},action:{backgroundColor:C.burgundy,paddingVertical:10,paddingHorizontal:13,borderRadius:9,alignItems:'center',marginTop:8},actionText:{color:C.white,fontWeight:'900',fontSize:12},
 secondary:{backgroundColor:C.white,borderWidth:1,borderColor:C.gold},secondaryText:{color:C.burgundy},
 field:{marginTop:12},label:{color:C.wine,textAlign:'right',fontWeight:'800',marginBottom:6},input:{backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:9,padding:11,color:C.ink},
 note:{color:C.muted,fontSize:11,lineHeight:19,textAlign:'right',marginTop:18}
});
