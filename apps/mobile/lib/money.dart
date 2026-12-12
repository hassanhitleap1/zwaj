// ignore_for_file: deprecated_member_use
// Coins wallet, card checkout, coin spending, chat gifts, earnings/withdrawals, daily check-in and daily picks.
import 'dart:math' as math;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';
import 'main.dart';
import 'screens.dart';

String platformName() {
  if (kIsWeb) return 'web';
  return defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
}

String formatMinor(dynamic minor, dynamic digits, String currency) {
  final d = int.tryParse(s(digits)) ?? 2;
  final value = (num.tryParse(s(minor)) ?? 0) / math.pow(10, d);
  return '${value.toStringAsFixed(d)} $currency';
}

String jod(dynamic fils) => formatMinor(fils, 3, 'JOD');
String newRequestId() => const Uuid().v4();

/// Friendly text for API errors that mean "you need more coins".
String coinError(bool ar, Object e) {
  if (e is ApiException && e.status == 402) {
    return tr(ar, 'رصيد العملات غير كافٍ. يمكنك شراء عملات من المحفظة.',
        'Not enough coins. You can buy coins in your wallet.');
  }
  return e.toString();
}

Future<int?> coinCost(String action) async {
  final wallet = await Api.get('/coins/wallet');
  for (final c in wallet['costs'] as List? ?? []) {
    if (c['action'] == action) return int.tryParse(s(c['cost']));
  }
  return null;
}

Future<bool> confirmCoins(
    BuildContext context, bool ar, String whatAr, String whatEn, int cost) async {
  final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
              title: Text(tr(ar, whatAr, whatEn)),
              content: Text(tr(ar, 'سيتم خصم $cost عملة من رصيدك.',
                  '$cost coins will be taken from your balance.')),
              actions: [
                TextButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: Text(tr(ar, 'إلغاء', 'Cancel'))),
                FilledButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: Text(tr(ar, 'تأكيد', 'Confirm')))
              ]));
  return ok ?? false;
}

/// Runs a coin purchase of an action after showing its current cost.
Future<RowData?> spendWithConfirm(BuildContext context, bool ar, String action,
    String whatAr, String whatEn, Future<RowData> Function() run) async {
  try {
    final cost = await coinCost(action);
    if (cost == null) {
      if (context.mounted) {
        notice(context, tr(ar, 'هذا الخيار غير متاح حالياً', 'Not available right now'));
      }
      return null;
    }
    if (!context.mounted) return null;
    if (!await confirmCoins(context, ar, whatAr, whatEn, cost)) return null;
    return await run();
  } catch (e) {
    if (context.mounted) notice(context, coinError(ar, e));
    return null;
  }
}

/// Like someone, offering to use coins when today's free likes are used up.
Future<RowData?> likeWithCoinsFallback(
    BuildContext context, bool ar, String targetId) async {
  try {
    return await Api.post('/discovery/likes', {'targetId': targetId});
  } catch (e) {
    if (!context.mounted) return null;
    if (e is ApiException && e.status == 403) {
      return spendWithConfirm(context, ar, 'extra_like',
          'انتهت اهتماماتك المجانية لليوم. إرسال اهتمام إضافي؟',
          'Free likes used up today. Send an extra like?', () {
        return Api.post('/discovery/likes',
            {'targetId': targetId, 'useCoins': true, 'requestId': newRequestId()});
      });
    }
    notice(context, e.toString());
    return null;
  }
}

/// Priority interest with an optional short note, shown first to the receiver.
Future<RowData?> sendPriorityInterest(
    BuildContext context, bool ar, String targetId) async {
  final note = TextEditingController();
  final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
              title: Text(tr(ar, 'اهتمام مميز', 'Priority interest')),
              content: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(tr(ar, 'يظهر اهتمامك أولاً مع رسالة قصيرة محترمة.',
                    'Your interest is shown first, with a short respectful note.')),
                const SizedBox(height: 12),
                TextField(
                    controller: note,
                    maxLength: 280,
                    maxLines: 3,
                    decoration: InputDecoration(
                        hintText: tr(ar, 'رسالة اختيارية', 'Optional note')))
              ]),
              actions: [
                TextButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: Text(tr(ar, 'إلغاء', 'Cancel'))),
                FilledButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: Text(tr(ar, 'متابعة', 'Continue')))
              ]));
  if (ok != true || !context.mounted) return null;
  final text = note.text.trim();
  return spendWithConfirm(
      context,
      ar,
      'priority_like',
      'إرسال اهتمام مميز؟',
      'Send priority interest?',
      () => Api.post('/coins/priority-like', {
            'targetId': targetId,
            'requestId': newRequestId(),
            if (text.isNotEmpty) 'note': text
          }));
}

/// Opens the provider's checkout. On the web the page returns to the wallet with `?payment=ID`.
Future<String?> startCheckout(
    BuildContext context, bool ar, RowData body, List providers) async {
  final options = <Map<String, String>>[];
  for (final p in providers) {
    options.add({'provider': s(p['id']), 'method': 'card'});
    if (p['mada'] == true) options.add({'provider': s(p['id']), 'method': 'mada'});
  }
  if (options.isEmpty) {
    notice(context, tr(ar, 'الدفع غير متاح حالياً', 'Payments are not available yet'));
    return null;
  }
  var selected = options.first;
  if (options.length > 1) {
    final picked = await showModalBottomSheet<Map<String, String>>(
        context: context,
        builder: (ctx) => SafeArea(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
              for (final o in options)
                ListTile(
                    leading: const Icon(Icons.credit_card),
                    title: Text(o['method'] == 'mada'
                        ? tr(ar, 'بطاقة مدى', 'mada card')
                        : o['provider'] == 'stripe'
                            ? tr(ar, 'بطاقة (Stripe)', 'Card (Stripe)')
                            : tr(ar, 'بطاقة (HyperPay)', 'Card (HyperPay)')),
                    onTap: () => Navigator.pop(ctx, o))
            ])));
    if (picked == null) return null;
    selected = picked;
  }
  try {
    final r = await Api.post('/payments/checkout', {
      ...body,
      'provider': selected['provider'],
      'method': selected['method'],
      'platform': platformName()
    });
    final url = Uri.parse(s(r['redirectUrl']));
    await launchUrl(url,
        mode: kIsWeb ? LaunchMode.platformDefault : LaunchMode.externalApplication,
        webOnlyWindowName: '_self');
    return s(r['paymentId']);
  } catch (e) {
    if (context.mounted) notice(context, e.toString());
    return null;
  }
}

class WalletScreen extends StatefulWidget {
  final bool ar;
  final String? paymentId;
  const WalletScreen({super.key, required this.ar, this.paymentId});
  @override
  State<WalletScreen> createState() => _WalletScreenState();
}

class _WalletScreenState extends State<WalletScreen> {
  late Future<RowData> future = load();
  String? waitingPayment;

  Future<RowData> load() async {
    final wallet = await Api.get('/coins/wallet');
    final store = await Api.get('/coins/store');
    return {'wallet': wallet, 'store': store};
  }

  void reload() => setState(() => future = load());

  @override
  void initState() {
    super.initState();
    waitingPayment = widget.paymentId;
    if (waitingPayment != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => checkPayment());
    }
  }

  Future<void> checkPayment() async {
    final id = waitingPayment;
    if (id == null) return;
    try {
      final p = await Api.get('/payments/$id');
      if (!mounted) return;
      final status = s(p['status']);
      notice(
          context,
          status == 'paid'
              ? tr(widget.ar, 'تم الدفع بنجاح', 'Payment successful')
              : status == 'pending'
                  ? tr(widget.ar, 'الدفع قيد المعالجة', 'Payment is still processing')
                  : tr(widget.ar, 'لم يكتمل الدفع', 'Payment was not completed'));
      if (status != 'pending') setState(() => waitingPayment = null);
      reload();
    } catch (e) {
      if (mounted) notice(context, e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final ar = widget.ar;
    return Scaffold(
        appBar: AppBar(title: Text(tr(ar, 'محفظة العملات', 'Coins wallet'))),
        body: FutureBuilder<RowData>(
            future: future,
            builder: (context, snap) {
              if (snap.connectionState != ConnectionState.done) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snap.hasError) {
                return empty(ar, '${snap.error}', '${snap.error}');
              }
              final wallet = Map<String, dynamic>.from(snap.data!['wallet']);
              final store = Map<String, dynamic>.from(snap.data!['store']);
              final providers = store['providers'] as List? ?? [];
              final canBuy = providers.isNotEmpty &&
                  (kIsWeb || store['mobilePurchasesEnabled'] == true);
              return ListView(padding: const EdgeInsets.all(18), children: [
                Card(
                    child: Padding(
                        padding: const EdgeInsets.all(22),
                        child: Column(children: [
                          const Icon(Icons.toll, color: gold, size: 40),
                          Text('${wallet['balance']}',
                              style: const TextStyle(
                                  fontSize: 40,
                                  fontWeight: FontWeight.bold,
                                  color: emerald)),
                          Text(tr(ar, 'عملة', 'coins')),
                          Text(
                              tr(ar, 'منها ${wallet['purchasedBalance']} مشتراة (تصلح للهدايا)',
                                  '${wallet['purchasedBalance']} purchased (usable for gifts)'),
                              style: const TextStyle(color: Colors.black54))
                        ]))),
                if (waitingPayment != null)
                  Card(
                      child: ListTile(
                          leading: const Icon(Icons.hourglass_top),
                          title: Text(tr(ar, 'هل أنهيت الدفع؟', 'Finished paying?')),
                          trailing: TextButton(
                              onPressed: checkPayment,
                              child: Text(tr(ar, 'تحقق', 'Check'))))),
                const SizedBox(height: 8),
                title(ar, 'شراء عملات', 'Buy coins'),
                if (!canBuy)
                  Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Text(providers.isEmpty
                          ? tr(ar, 'الدفع غير متاح حالياً.', 'Payments are not available yet.')
                          : tr(ar, 'يمكنك شراء العملات من نسخة الويب.',
                              'You can buy coins on the web version.'))),
                for (final k in store['packs'] as List? ?? [])
                  Card(
                      child: ListTile(
                          leading: const Icon(Icons.toll, color: gold),
                          title: Text(tr(ar, '${k['coins']} عملة', '${k['coins']} coins'),
                              style: const TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(formatMinor(
                              k['amount_minor'], k['minor_digits'], s(k['currency']))),
                          trailing: canBuy
                              ? FilledButton(
                                  onPressed: () async {
                                    final id = await startCheckout(context, ar,
                                        {'kind': 'coins', 'packId': k['id']}, providers);
                                    if (id != null && mounted) {
                                      setState(() => waitingPayment = id);
                                    }
                                  },
                                  child: Text(tr(ar, 'شراء', 'Buy')))
                              : null)),
                const SizedBox(height: 8),
                title(ar, 'ماذا تشتري العملات', 'What coins buy'),
                for (final c in wallet['costs'] as List? ?? [])
                  ListTile(
                      dense: true,
                      title: Text(costLabel(ar, s(c['action']))),
                      trailing: Text(tr(ar, '${c['cost']} عملة', '${c['cost']} coins'))),
                const SizedBox(height: 8),
                title(ar, 'السجل', 'History'),
                for (final h in wallet['history'] as List? ?? [])
                  ListTile(
                      dense: true,
                      leading: Icon(
                          (h['delta'] as num) > 0 ? Icons.add_circle_outline : Icons.remove_circle_outline,
                          color: (h['delta'] as num) > 0 ? emerald : Colors.black45),
                      title: Text(reasonLabel(ar, s(h['reason']), s(h['detail']))),
                      subtitle: Text(s(h['created_at']).replaceFirst('T', ' ').split('.').first),
                      trailing: Text('${(h['delta'] as num) > 0 ? '+' : ''}${h['delta']}'))
              ]);
            }));
  }
}

String costLabel(bool ar, String action) => switch (action) {
      'priority_like' => tr(ar, 'اهتمام مميز مع رسالة', 'Priority interest with a note'),
      'extra_like' => tr(ar, 'اهتمام إضافي بعد الحد اليومي', 'Extra like after the daily limit'),
      'boost' => tr(ar, 'تعزيز الظهور 30 دقيقة', 'Boost for 30 minutes'),
      'reveal_likes_day' => tr(ar, 'معرفة المعجبين ليوم', 'See who liked you for a day'),
      _ => action
    };

String reasonLabel(bool ar, String reason, String detail) => switch (reason) {
      'purchase' => tr(ar, 'شراء عملات', 'Coins bought'),
      'spend' => costLabel(ar, detail),
      'plan_grant' => tr(ar, 'عملات العضوية', 'Membership coins'),
      'checkin' => tr(ar, 'مكافأة الحضور اليومي', 'Daily check-in'),
      'gift' => tr(ar, 'هدية مرسلة', 'Gift sent'),
      'admin_adjust' => tr(ar, 'تعديل من الدعم', 'Support adjustment'),
      _ => reason
    };

/// Gift picker for a chat. Returns true when a gift was sent.
Future<bool> showGiftSheet(BuildContext context, bool ar, String conversationId) async {
  RowData catalog;
  try {
    catalog = await Api.get('/gifts/catalog');
  } catch (e) {
    if (context.mounted) notice(context, e.toString());
    return false;
  }
  if (!context.mounted) return false;
  if (catalog['enabled'] != true) {
    notice(context, tr(ar, 'الهدايا غير متاحة حالياً', 'Gifts are not available'));
    return false;
  }
  final gift = await showModalBottomSheet<Map>(
      context: context,
      builder: (ctx) => SafeArea(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
            Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                    tr(ar, 'رصيد العملات المشتراة: ${catalog['purchasedBalance']}',
                        'Purchased coins: ${catalog['purchasedBalance']}'),
                    style: const TextStyle(fontWeight: FontWeight.bold))),
            for (final g in catalog['gifts'] as List? ?? [])
              ListTile(
                  leading: Text(s(g['emoji']), style: const TextStyle(fontSize: 28)),
                  title: Text(s(g[ar ? 'name_ar' : 'name_en'])),
                  subtitle: Text(tr(ar, '${g['coin_cost']} عملة', '${g['coin_cost']} coins')),
                  onTap: () => Navigator.pop(ctx, g as Map)),
            Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                child: Text(
                    tr(ar, 'الهدايا تُدفع بالعملات المشتراة فقط. لا تُرسل هدايا تحت ضغط أو لشخص لا تعرفه جيداً.',
                        'Gifts use purchased coins only. Never send gifts under pressure or to someone you don’t know well.'),
                    style: const TextStyle(fontSize: 12, color: Colors.black54)))
          ])));
  if (gift == null || !context.mounted) return false;
  final ok = await confirmCoins(
      context, ar, 'إرسال ${gift['name_ar']}؟', 'Send ${gift['name_en']}?', int.tryParse(s(gift['coin_cost'])) ?? 0);
  if (!ok) return false;
  try {
    await Api.post('/gifts/send',
        {'conversationId': conversationId, 'giftType': gift['id'], 'requestId': newRequestId()});
    if (context.mounted) notice(context, tr(ar, 'تم إرسال الهدية', 'Gift sent'));
    return true;
  } catch (e) {
    if (context.mounted) {
      notice(
          context,
          e is ApiException && e.status == 402
              ? tr(ar, 'تحتاج عملات مشتراة لإرسال الهدية.', 'You need purchased coins to send this gift.')
              : e.toString());
    }
    return false;
  }
}

class EarningsScreen extends StatelessWidget {
  final bool ar;
  const EarningsScreen({super.key, required this.ar});

  static const methods = ['cliq', 'zaincash', 'orange_money'];
  String methodName(String m) => switch (m) {
        'cliq' => tr(ar, 'كليك', 'CliQ'),
        'zaincash' => tr(ar, 'زين كاش', 'Zain Cash'),
        'orange_money' => tr(ar, 'أورنج موني', 'Orange Money'),
        _ => m
      };
  String reasonText(String? r) => switch (r) {
        'verification_required' => tr(ar, 'السحب متاح للحسابات الموثقة فقط.', 'Withdrawals need a verified account.'),
        'under_review' => tr(ar, 'السحب متوقف مؤقتاً أثناء مراجعة بلاغ.', 'Withdrawals are paused while a report is reviewed.'),
        'account_inactive' => tr(ar, 'الحساب غير نشط.', 'Your account is not active.'),
        _ => ''
      };

  Future<void> editMethod(BuildContext context, String method, Map? current, VoidCallback reload) async {
    final account = TextEditingController(text: s(current?['account']));
    final name = TextEditingController(text: s(current?['holder_name']));
    final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
                title: Text(methodName(method)),
                content: Column(mainAxisSize: MainAxisSize.min, children: [
                  TextField(
                      controller: account,
                      decoration: InputDecoration(
                          labelText: method == 'cliq'
                              ? tr(ar, 'اسم كليك المستعار أو رقم الجوال', 'CliQ alias or mobile number')
                              : tr(ar, 'رقم جوال المحفظة', 'Wallet mobile number'))),
                  const SizedBox(height: 10),
                  TextField(
                      controller: name,
                      decoration: InputDecoration(
                          labelText: tr(ar, 'الاسم كما في الهوية', 'Name as on your ID')))
                ]),
                actions: [
                  if (current != null)
                    TextButton(
                        onPressed: () async {
                          await Api.request('/earnings/payout-methods/$method', method: 'DELETE');
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        },
                        child: Text(tr(ar, 'حذف', 'Remove'))),
                  TextButton(
                      onPressed: () => Navigator.pop(ctx, false),
                      child: Text(tr(ar, 'إلغاء', 'Cancel'))),
                  FilledButton(
                      onPressed: () async {
                        try {
                          await Api.put('/earnings/payout-methods/$method',
                              {'account': account.text.trim(), 'holderName': name.text.trim()});
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        } catch (e) {
                          if (ctx.mounted) notice(ctx, e.toString());
                        }
                      },
                      child: Text(tr(ar, 'حفظ', 'Save')))
                ]));
    if (ok == true) reload();
  }

  Future<void> withdraw(BuildContext context, RowData data, VoidCallback reload) async {
    final saved = (data['payoutMethods'] as List? ?? []).map((m) => s(m['method'])).toList();
    if (saved.isEmpty) {
      notice(context, tr(ar, 'أضف طريقة استلام أولاً', 'Add a payout method first'));
      return;
    }
    final amount = TextEditingController(
        text: ((num.tryParse(s(data['availableMinor'])) ?? 0) / 1000).toStringAsFixed(3));
    var method = saved.first;
    final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
            builder: (ctx, setLocal) => AlertDialog(
                    title: Text(tr(ar, 'طلب سحب', 'Withdraw')),
                    content: Column(mainAxisSize: MainAxisSize.min, children: [
                      TextField(
                          controller: amount,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: InputDecoration(
                              labelText: tr(ar, 'المبلغ (د.أ)', 'Amount (JOD)'),
                              helperText: tr(ar, 'الحد الأدنى ${jod(data['minWithdrawalMinor'])}',
                                  'Minimum ${jod(data['minWithdrawalMinor'])}'))),
                      DropdownButton<String>(
                          value: method,
                          isExpanded: true,
                          items: [
                            for (final m in saved) DropdownMenuItem(value: m, child: Text(methodName(m)))
                          ],
                          onChanged: (v) => setLocal(() => method = v ?? method))
                    ]),
                    actions: [
                      TextButton(
                          onPressed: () => Navigator.pop(ctx, false),
                          child: Text(tr(ar, 'إلغاء', 'Cancel'))),
                      FilledButton(
                          onPressed: () => Navigator.pop(ctx, true),
                          child: Text(tr(ar, 'إرسال الطلب', 'Request')))
                    ])));
    if (ok != true || !context.mounted) return;
    final fils = ((double.tryParse(amount.text.trim()) ?? 0) * 100).round() * 10;
    try {
      await Api.post('/earnings/withdrawals',
          {'amountMinor': fils, 'method': method, 'requestId': newRequestId()});
      if (context.mounted) {
        notice(context, tr(ar, 'تم إرسال طلب السحب. سيتم التحويل بعد المراجعة.',
            'Withdrawal requested. It will be sent after review.'));
      }
      reload();
    } catch (e) {
      if (context.mounted) notice(context, e.toString());
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'أرباح الهدايا والسحب', 'Gift earnings'))),
      body: LoadPanel<RowData>(
          ar: ar,
          load: () => Api.get('/earnings'),
          builder: (data, reload) {
            final saved = {
              for (final m in data['payoutMethods'] as List? ?? []) s(m['method']): m as Map
            };
            return ListView(padding: const EdgeInsets.all(18), children: [
              Card(
                  child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(children: [
                        Text(tr(ar, 'متاح للسحب', 'Available'),
                            style: const TextStyle(color: Colors.black54)),
                        Text(jod(data['availableMinor']),
                            style: const TextStyle(
                                fontSize: 32, fontWeight: FontWeight.bold, color: emerald)),
                        if ((num.tryParse(s(data['heldMinor'])) ?? 0) > 0)
                          Text(tr(ar, 'قيد الانتظار ${jod(data['heldMinor'])} (تُتاح بعد ${data['holdDays']} أيام)',
                              '${jod(data['heldMinor'])} on hold (available after ${data['holdDays']} days)')),
                        const SizedBox(height: 6),
                        Text(tr(ar, 'رسوم المنصة ${data['feePercent']}% تُخصم عند استلام الهدية',
                            'A ${data['feePercent']}% platform fee is taken when a gift arrives'),
                            style: const TextStyle(fontSize: 12, color: Colors.black54)),
                        const SizedBox(height: 12),
                        if (data['canWithdraw'] != true)
                          Text(reasonText(s(data['reason'])), textAlign: TextAlign.center)
                        else
                          FilledButton(
                              onPressed: () => withdraw(context, data, reload),
                              child: Text(tr(ar, 'طلب سحب', 'Withdraw')))
                      ]))),
              title(ar, 'طرق الاستلام', 'Payout methods'),
              for (final m in methods)
                Card(
                    child: ListTile(
                        leading: const Icon(Icons.account_balance_wallet_outlined),
                        title: Text(methodName(m)),
                        subtitle: Text(saved[m] == null
                            ? tr(ar, 'غير مضاف', 'Not added')
                            : '${saved[m]!['account']} · ${saved[m]!['holder_name']}'),
                        trailing: const Icon(Icons.edit_outlined),
                        onTap: () => editMethod(context, m, saved[m], reload))),
              title(ar, 'طلبات السحب', 'Withdrawals'),
              for (final w in data['withdrawals'] as List? ?? [])
                Card(
                    child: ListTile(
                        title: Text('${jod(w['amount_minor'])} · ${methodName(s(w['method']))}'),
                        subtitle: Text(switch (s(w['status'])) {
                          'pending' => tr(ar, 'بانتظار التحويل', 'Waiting to be sent'),
                          'paid' => tr(ar, 'تم التحويل · ${w['payout_reference']}', 'Sent · ${w['payout_reference']}'),
                          'rejected' => tr(ar, 'مرفوض: ${w['reject_reason']}', 'Rejected: ${w['reject_reason']}'),
                          _ => tr(ar, 'ملغى', 'Cancelled')
                        }),
                        trailing: w['status'] == 'pending'
                            ? TextButton(
                                onPressed: () async {
                                  try {
                                    await Api.post('/earnings/withdrawals/${w['id']}/cancel');
                                    reload();
                                  } catch (e) {
                                    if (context.mounted) notice(context, e.toString());
                                  }
                                },
                                child: Text(tr(ar, 'إلغاء', 'Cancel')))
                            : null)),
              title(ar, 'السجل', 'History'),
              for (final h in data['history'] as List? ?? [])
                ListTile(
                    dense: true,
                    title: Text(switch (s(h['reason'])) {
                      'gift_received' => tr(ar, 'هدية مستلمة', 'Gift received'),
                      'withdrawal' => tr(ar, 'سحب', 'Withdrawal'),
                      'withdrawal_reversed' => tr(ar, 'إرجاع مبلغ سحب', 'Withdrawal returned'),
                      _ => s(h['reason'])
                    }),
                    subtitle: Text(s(h['created_at']).split('T').first),
                    trailing: Text(jod(h['amount_minor'])))
            ]);
          }));
}

/// Daily check-in, streak and real counts of what is waiting.
class TodayCard extends StatefulWidget {
  final bool ar;
  const TodayCard({super.key, required this.ar});
  @override
  State<TodayCard> createState() => _TodayCardState();
}

class _TodayCardState extends State<TodayCard> {
  late Future<RowData> future = Api.get('/engagement/today');
  bool busy = false;

  Future<void> checkIn() async {
    setState(() => busy = true);
    try {
      final r = await Api.post('/engagement/check-in');
      if (mounted) {
        final ar = widget.ar;
        notice(
            context,
            r['alreadyCheckedIn'] == true
                ? tr(ar, 'سجلت حضورك اليوم', 'Already checked in today')
                : tr(ar, '+${r['coinsEarned']} عملة · ${r['streak']} يوم متتالي',
                    '+${r['coinsEarned']} coins · ${r['streak']}-day streak'));
        setState(() => future = Api.get('/engagement/today'));
      }
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ar = widget.ar;
    return FutureBuilder<RowData>(
        future: future,
        builder: (context, snap) {
          if (!snap.hasData) return const SizedBox.shrink();
          final t = snap.data!;
          Widget chip(IconData icon, String label) =>
              Chip(avatar: Icon(icon, size: 16, color: emerald), label: Text(label));
          return Card(
              child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Icon(Icons.local_fire_department_outlined, color: gold),
                      const SizedBox(width: 6),
                      Expanded(
                          child: Text(
                              tr(ar, 'سلسلة الحضور: ${t['streak']} يوم', 'Streak: ${t['streak']} days'),
                              style: const TextStyle(fontWeight: FontWeight.bold))),
                      if (t['checkedIn'] != true)
                        FilledButton(
                            onPressed: busy ? null : checkIn,
                            child: Text(tr(ar, 'سجّل حضورك +${t['nextReward']}',
                                'Check in +${t['nextReward']}')))
                      else
                        const Icon(Icons.check_circle, color: emerald)
                    ]),
                    if (t['checkedIn'] != true || (t['checkInsToBonus'] ?? 0) > 1)
                      Text(
                          tr(ar, 'مكافأة إضافية بعد ${t['checkInsToBonus']} تسجيل',
                              'Bonus in ${t['checkInsToBonus']} check-ins'),
                          style: const TextStyle(fontSize: 12, color: Colors.black54)),
                    const SizedBox(height: 6),
                    Wrap(spacing: 6, runSpacing: 4, children: [
                      if ((t['likesWaiting'] ?? 0) > 0)
                        chip(Icons.favorite_border, tr(ar, '${t['likesWaiting']} اهتمام بانتظارك', '${t['likesWaiting']} likes waiting')),
                      if ((t['newMatches'] ?? 0) > 0)
                        chip(Icons.handshake_outlined, tr(ar, '${t['newMatches']} توافق جديد', '${t['newMatches']} new matches')),
                      if ((t['repliesWaiting'] ?? 0) > 0)
                        chip(Icons.mark_chat_unread_outlined, tr(ar, '${t['repliesWaiting']} رسالة تنتظر ردك', '${t['repliesWaiting']} replies waiting')),
                      ActionChip(
                          avatar: const Icon(Icons.auto_awesome, size: 16, color: gold),
                          label: Text(tr(ar, 'اختيارات اليوم', "Today's picks")),
                          onPressed: () => Navigator.push(context,
                              MaterialPageRoute(builder: (_) => DailyPicksScreen(ar: ar))))
                    ])
                  ])));
        });
  }
}

class DailyPicksScreen extends StatelessWidget {
  final bool ar;
  const DailyPicksScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'اختيارات اليوم', "Today's picks"))),
      body: LoadPanel<RowData>(
          ar: ar,
          load: () => Api.get('/engagement/daily-picks'),
          builder: (data, reload) {
            final picks = data['picks'] as List? ?? [];
            return ListView(padding: const EdgeInsets.all(18), children: [
              Text(tr(ar, 'مجموعة صغيرة مختارة لك من ترشيحاتك، تتجدد كل يوم.',
                  'A short list chosen from your recommendations, new every day.')),
              if (picks.isEmpty)
                Padding(
                    padding: const EdgeInsets.only(top: 50),
                    child: empty(ar, 'لا توجد اختيارات اليوم. عد غداً.', 'No picks today. Come back tomorrow.')),
              for (final p in picks)
                Card(
                    child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(
                                child: Text('${p['display_name']}، ${p['age']}',
                                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold))),
                            if (p['verified'] == true) const Icon(Icons.verified, color: emerald, size: 18)
                          ]),
                          Text('${p['city']} · ${p['country']}', style: const TextStyle(color: Colors.black54)),
                          if (s(p['bio']).isNotEmpty)
                            Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(s(p['bio']))),
                          const SizedBox(height: 8),
                          p['liked'] == true
                              ? Text(tr(ar, 'تم إرسال اهتمامك', 'Interest sent'),
                                  style: const TextStyle(color: emerald))
                              : Row(children: [
                                  Expanded(
                                      child: FilledButton.icon(
                                          icon: const Icon(Icons.favorite_border),
                                          label: Text(tr(ar, 'أبدي اهتماماً', 'Show interest')),
                                          onPressed: () async {
                                            final r = await likeWithCoinsFallback(context, ar, s(p['id']));
                                            if (r != null) reload();
                                          })),
                                  const SizedBox(width: 8),
                                  OutlinedButton(
                                      onPressed: () async {
                                        final r = await sendPriorityInterest(context, ar, s(p['id']));
                                        if (r != null) reload();
                                      },
                                      child: const Icon(Icons.star_outline, color: gold))
                                ])
                        ])))
            ]);
          }));
}
