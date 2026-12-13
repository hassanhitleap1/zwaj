// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';
import 'photos.dart';
import 'main.dart';
import 'money.dart';

String tr(bool ar, String a, String e) => ar ? a : e;
String s(dynamic value) => value?.toString() ?? '';
void notice(BuildContext context, String text) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
}

Widget empty(bool ar, String a, String e) => Center(
    child: Padding(
        padding: const EdgeInsets.all(28),
        child: Text(tr(ar, a, e), textAlign: TextAlign.center)));
Widget title(bool ar, String a, String e) => Text(tr(ar, a, e),
    style: const TextStyle(
        fontSize: 25, fontWeight: FontWeight.bold, color: emerald));
String dateOnly(DateTime d) => d.toIso8601String().substring(0, 10);

class AuthScreen extends StatefulWidget {
  final bool ar;
  final VoidCallback onLanguage;
  const AuthScreen({super.key, required this.ar, required this.onLanguage});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final email = TextEditingController(), password = TextEditingController();
  bool signup = false, busy = false;
  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    setState(() => busy = true);
    try {
      if (signup) {
        final response = await supabase.auth
            .signUp(email: email.text.trim(), password: password.text);
        if (mounted && response.session == null) {
          notice(
              context,
              tr(widget.ar, 'تحقق من بريدك لتفعيل الحساب.',
                  'Check your email to confirm your account.'));
        }
      } else {
        await supabase.auth.signInWithPassword(
            email: email.text.trim(), password: password.text);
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
    return Scaffold(
        appBar: AppBar(actions: [
          TextButton(
              onPressed: widget.onLanguage,
              child: Text(ar ? 'English' : 'العربية'))
        ]),
        body: SafeArea(
            child: Center(
                child: SingleChildScrollView(
                    padding: const EdgeInsets.all(26),
                    child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 440),
                        child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Icon(Icons.favorite_border_rounded,
                                  color: emerald, size: 72),
                              const SizedBox(height: 12),
                              Text(tr(ar, 'سَكَن', 'SAKAN'),
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                      fontSize: 42,
                                      fontWeight: FontWeight.w800,
                                      color: emerald)),
                              Text(
                                  tr(ar, 'تعارف جاد. بداية مطمئنة.',
                                      'Serious intentions. A trusted beginning.'),
                                  textAlign: TextAlign.center),
                              const SizedBox(height: 36),
                              title(
                                  ar,
                                  signup ? 'ابدأ رحلتك' : 'أهلاً بعودتك',
                                  signup
                                      ? 'Start your journey'
                                      : 'Welcome back'),
                              const SizedBox(height: 16),
                              TextField(
                                  controller: email,
                                  keyboardType: TextInputType.emailAddress,
                                  decoration: InputDecoration(
                                      labelText: tr(
                                          ar, 'البريد الإلكتروني', 'Email'))),
                              const SizedBox(height: 12),
                              TextField(
                                  controller: password,
                                  obscureText: true,
                                  decoration: InputDecoration(
                                      labelText:
                                          tr(ar, 'كلمة المرور', 'Password'))),
                              const SizedBox(height: 16),
                              FilledButton(
                                  onPressed: busy ? null : submit,
                                  child: Text(busy
                                      ? '…'
                                      : tr(
                                          ar,
                                          signup
                                              ? 'إنشاء حساب'
                                              : 'تسجيل الدخول',
                                          signup
                                              ? 'Create account'
                                              : 'Sign in'))),
                              TextButton(
                                  onPressed: busy
                                      ? null
                                      : () => setState(() => signup = !signup),
                                  child: Text(tr(
                                      ar,
                                      signup
                                          ? 'لديك حساب؟ تسجيل الدخول'
                                          : 'ليس لديك حساب؟ سجل الآن',
                                      signup
                                          ? 'Already registered? Sign in'
                                          : 'New here? Register'))),
                              const SizedBox(height: 12),
                              Text(
                                  tr(
                                      ar,
                                      'للبالغين 18+ فقط. لا تشارك معلوماتك الخاصة أو ترسل المال لأي شخص.',
                                      'Adults 18+ only. Keep personal information private and never send money to another user.'),
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                      fontSize: 12, color: Colors.black54)),
                            ]))))));
  }
}

class ProfileGate extends StatefulWidget {
  final bool ar;
  final VoidCallback onLanguage;
  const ProfileGate({super.key, required this.ar, required this.onLanguage});
  @override
  State<ProfileGate> createState() => _ProfileGateState();
}

class _ProfileGateState extends State<ProfileGate> {
  late Future<RowData?> state = load();
  Future<RowData?> load() async {
    try {
      return await Api.get('/profiles/me');
    } on ApiException catch (e) {
      if (e.status == 404) return null;
      rethrow;
    }
  }

  void refresh() => setState(() => state = load());
  @override
  Widget build(BuildContext context) => FutureBuilder<RowData?>(
      future: state,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Scaffold(
              body: Center(child: CircularProgressIndicator()));
        }
        if (snapshot.hasError) {
          return Scaffold(
              appBar: AppBar(actions: [
                TextButton(
                    onPressed: () => supabase.auth.signOut(),
                    child: Text(tr(widget.ar, 'خروج', 'Sign out')))
              ]),
              body: Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text('${snapshot.error}'),
                FilledButton(
                    onPressed: refresh,
                    child: Text(tr(widget.ar, 'إعادة المحاولة', 'Retry')))
              ])));
        }
        return snapshot.data == null
            ? ProfileEditor(ar: widget.ar, onSaved: refresh)
            : HomeShell(
                ar: widget.ar,
                data: snapshot.data!,
                onLanguage: widget.onLanguage,
                onChanged: refresh);
      });
}

class ProfileEditor extends StatefulWidget {
  final bool ar;
  final RowData? data;
  final VoidCallback onSaved;
  const ProfileEditor(
      {super.key, required this.ar, this.data, required this.onSaved});
  @override
  State<ProfileEditor> createState() => _ProfileEditorState();
}

class _ProfileEditorState extends State<ProfileEditor> {
  final name = TextEditingController(),
      city = TextEditingController(),
      bio = TextEditingController(),
      goals = TextEditingController(),
      interests = TextEditingController(),
      height = TextEditingController(), weight = TextEditingController(),
      profession = TextEditingController(), religion = TextEditingController();
  DateTime? birth;
  String gender = 'male', country = 'JO', marital = 'single';
  String nationality = '', education = '', marriageType = '', polygamy = '', hijab = '';
  bool visible = true, busy = false;
  @override
  void initState() {
    super.initState();
    final p = widget.data;
    if (p != null) {
      name.text = s(p['display_name']);
      city.text = s(p['city']);
      bio.text = s(p['bio']);
      goals.text = s(p['goals']);
      interests.text = (p['interests'] as List? ?? []).join(', ');
      birth = DateTime.tryParse(s(p['birth_date']));
      gender = s(p['gender']);
      country = s(p['country']);
      marital = s(p['marital_status']);
      visible = p['visible'] == true;
      height.text = s(p['height_cm']); weight.text = s(p['weight_kg']);
      profession.text = s(p['profession']); religion.text = s(p['religion']);
      nationality = s(p['nationality']); education = s(p['education_level']);
      marriageType = s(p['marriage_type']); polygamy = s(p['accepts_polygamy']);
      hijab = s(p['hijab_preference']);
    }
  }

  @override
  void dispose() {
    for (final c in [name, city, bio, goals, interests, height, weight, profession, religion]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> save() async {
    if (birth == null) {
      notice(context,
          tr(widget.ar, 'اختر تاريخ الميلاد', 'Choose your date of birth'));
      return;
    }
    setState(() => busy = true);
    try {
      await Api.put('/profiles/me', {
        'displayName': name.text,
        'birthDate': dateOnly(birth!),
        'gender': gender,
        'country': country,
        'city': city.text,
        'bio': bio.text,
        'goals': goals.text,
        'interests': interests.text
            .split(RegExp('[,،]'))
            .map((x) => x.trim())
            .where((x) => x.isNotEmpty)
            .toList(),
        'maritalStatus': marital,
        'heightCm': height.text.trim().isEmpty ? null : int.tryParse(height.text.trim()),
        'weightKg': weight.text.trim().isEmpty ? null : int.tryParse(weight.text.trim()),
        'profession': profession.text.trim().isEmpty ? null : profession.text.trim(),
        'religion': religion.text.trim().isEmpty ? null : religion.text.trim(),
        'nationality': nationality.isEmpty ? null : nationality,
        'educationLevel': education.isEmpty ? null : education,
        'marriageType': marriageType.isEmpty ? null : marriageType,
        'acceptsPolygamy': polygamy.isEmpty ? null : polygamy,
        'hijabPreference': gender == 'female' && hijab.isNotEmpty ? hijab : null,
        'visible': visible
      });
      if (mounted) widget.onSaved();
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ar = widget.ar;
    final now = DateTime.now();
    return Scaffold(
        appBar: AppBar(title: Text(tr(ar, 'ملفك الشخصي', 'Your profile'))),
        body: ListView(padding: const EdgeInsets.all(20), children: [
          title(ar, 'خلينا نتعرف عليك', 'Tell us about yourself'),
          const SizedBox(height: 8),
          Text(tr(
              ar,
              'معلوماتك تُستخدم لترشيح أشخاص مناسبين. لا يتم عرض تاريخ ميلادك الكامل.',
              'Your details improve recommendations. Your full date of birth stays private.')),
          const SizedBox(height: 18),
          TextField(
              controller: name,
              decoration: InputDecoration(
                  labelText: tr(ar, 'الاسم المعروض', 'Display name'))),
          const SizedBox(height: 10),
          OutlinedButton.icon(
              icon: const Icon(Icons.calendar_month),
              onPressed: widget.data != null
                  ? null
                  : () async {
                      final selected = await showDatePicker(
                          context: context,
                          initialDate: DateTime(now.year - 25, 1, 1),
                          firstDate:
                              DateTime(now.year - 100, now.month, now.day),
                          lastDate:
                              DateTime(now.year - 18, now.month, now.day));
                      if (selected != null && mounted) {
                        setState(() => birth = selected);
                      }
                    },
              label: Text(birth == null
                  ? tr(ar, 'تاريخ الميلاد', 'Date of birth')
                  : dateOnly(birth!))),
          DropdownButtonFormField<String>(
              initialValue: gender,
              decoration: InputDecoration(labelText: tr(ar, 'الجنس', 'Gender')),
              items: [
                DropdownMenuItem(
                    value: 'male', child: Text(tr(ar, 'ذكر', 'Male'))),
                DropdownMenuItem(
                    value: 'female', child: Text(tr(ar, 'أنثى', 'Female')))
              ],
              onChanged: widget.data != null
                  ? null
                  : (v) => setState(() => gender = v!)),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
              initialValue: country,
              decoration:
                  InputDecoration(labelText: tr(ar, 'الدولة', 'Country')),
              items: [
                DropdownMenuItem(
                    value: 'JO', child: Text(tr(ar, 'الأردن', 'Jordan'))),
                DropdownMenuItem(
                    value: 'SA',
                    child: Text(tr(ar, 'السعودية', 'Saudi Arabia'))),
                DropdownMenuItem(
                    value: 'AE', child: Text(tr(ar, 'الإمارات', 'UAE')))
              ],
              onChanged: (v) => setState(() => country = v!)),
          const SizedBox(height: 10),
          TextField(
              controller: city,
              decoration:
                  InputDecoration(labelText: tr(ar, 'المدينة', 'City'))),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
              initialValue: marital,
              decoration: InputDecoration(
                  labelText: tr(ar, 'الحالة الاجتماعية', 'Marital status')),
              items: [
                for (final v in ['single', 'divorced', 'widowed', 'other'])
                  DropdownMenuItem(
                      value: v,
                      child: Text(ar
                          ? {
                              'single': 'أعزب',
                              'divorced': 'مطلق',
                              'widowed': 'أرمل',
                              'other': 'أخرى'
                            }[v]!
                          : v))
              ],
              onChanged: (v) => setState(() => marital = v!)),
          const SizedBox(height: 10),

          const SizedBox(height: 22),
          Text(tr(ar, 'معلومات إضافية اختيارية', 'Optional matrimonial details'), style: const TextStyle(fontSize:20,fontWeight:FontWeight.w700)),
          const SizedBox(height: 6),
          Text(tr(ar, 'لا تظهر هذه الإجابات للآخرين تلقائياً. يمكنك ترك أي منها فارغاً.', 'These sensitive answers are optional and not automatically shared.')),
          const SizedBox(height: 12),
          TextField(controller: height, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr(ar,'الطول (سم)','Height (cm)'))),
          const SizedBox(height: 10),
          TextField(controller: weight, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr(ar,'الوزن (كغ)','Weight (kg)'))),
          const SizedBox(height: 10),
          TextField(controller: profession, maxLength: 100, decoration: InputDecoration(labelText: tr(ar,'المهنة','Profession'))),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            value: nationality,
            decoration: InputDecoration(labelText: tr(ar,'الجنسية','Nationality')),
            items: [
              DropdownMenuItem(value:'',child: Text(tr(ar,'غير محدد','Not specified'))),
              DropdownMenuItem(value:'JO',child: Text(tr(ar,'الأردن','Jordan'))),
              DropdownMenuItem(value:'SA',child: Text(tr(ar,'السعودية','Saudi Arabia'))),
              DropdownMenuItem(value:'AE',child: Text(tr(ar,'الإمارات','UAE')))
            ],
            onChanged:(v)=>setState(()=>nationality=v??'')),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            value: education,
            decoration: InputDecoration(labelText: tr(ar,'المستوى التعليمي','Education')),
            items: [
              DropdownMenuItem(value:'',child: Text(tr(ar,'غير محدد','Not specified'))),
              for(final v in ['secondary','diploma','bachelor','master','doctorate','other'])
                DropdownMenuItem(value:v,child:Text(ar?{
                'secondary':'ثانوي','diploma':'دبلوم','bachelor':'بكالوريوس',
                'master':'ماجستير','doctorate':'دكتوراه','other':'أخرى'}[v]!:v))
            ],onChanged:(v)=>setState(()=>education=v??'')),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            value: marriageType,
            decoration: InputDecoration(labelText: tr(ar,'نوع الزواج','Marriage type')),
            items: [
              DropdownMenuItem(value:'',child:Text(tr(ar,'غير محدد','Not specified'))),
              DropdownMenuItem(value:'traditional',child:Text(tr(ar,'تقليدي','Traditional'))),
              DropdownMenuItem(value:'special_conditions',child:Text(tr(ar,'شروط متفق عليها','Agreed conditions'))),
              DropdownMenuItem(value:'discuss',child:Text(tr(ar,'قابل للنقاش','Open to discussion')))
            ],onChanged:(v)=>setState(()=>marriageType=v??'')),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            value: polygamy,
            decoration: InputDecoration(labelText: tr(ar,'الموقف من التعدد','Polygamy preference')),
            items: [
              DropdownMenuItem(value:'',child:Text(tr(ar,'غير محدد','Not specified'))),
              DropdownMenuItem(value:'yes',child:Text(tr(ar,'موافق','Accept'))),
              DropdownMenuItem(value:'no',child:Text(tr(ar,'غير موافق','Do not accept'))),
              DropdownMenuItem(value:'discuss',child:Text(tr(ar,'للنقاش','Discuss')))
            ],onChanged:(v)=>setState(()=>polygamy=v??'')),
          if(gender=='female') ...[
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              value: hijab,
              decoration: InputDecoration(labelText: tr(ar,'الحجاب (اختياري)','Hijab (optional)')),
              items: [
                DropdownMenuItem(value:'',child:Text(tr(ar,'غير محدد','Not specified'))),
                DropdownMenuItem(value:'wears',child:Text(tr(ar,'محجبة','Wears hijab'))),
                DropdownMenuItem(value:'does_not_wear',child:Text(tr(ar,'غير محجبة','Does not wear hijab'))),
                DropdownMenuItem(value:'prefer_not_to_say',child:Text(tr(ar,'لا أرغب بالإجابة','Prefer not to say')))
              ],onChanged:(v)=>setState(()=>hijab=v??'')),
          ],
          const SizedBox(height: 10),
          TextField(controller: religion, maxLength: 40, decoration: InputDecoration(labelText: tr(ar,'الديانة (اختياري)','Religion (optional)'))),
          const SizedBox(height: 14),
          TextField(
              controller: bio,
              maxLines: 3,
              maxLength: 1000,
              decoration:
                  InputDecoration(labelText: tr(ar, 'نبذة عنك', 'About you'))),
          TextField(
              controller: goals,
              maxLines: 2,
              maxLength: 500,
              decoration: InputDecoration(
                  labelText: tr(ar, 'أهدافك من الزواج', 'Marriage goals'))),
          TextField(
              controller: interests,
              decoration: InputDecoration(
                  labelText: tr(ar, 'اهتماماتك (افصل بفاصلة)',
                      'Interests (comma separated)'))),
          SwitchListTile(
              title: Text(tr(ar, 'إظهار حسابي في الترشيحات',
                  'Show my profile in discovery')),
              value: visible,
              onChanged: (v) => setState(() => visible = v)),
          FilledButton(
              onPressed: busy ? null : save,
              child: Text(tr(ar, 'حفظ ومتابعة', 'Save and continue')))
        ]));
  }
}

class HomeShell extends StatefulWidget {
  final bool ar;
  final RowData data;
  final VoidCallback onLanguage, onChanged;
  const HomeShell(
      {super.key,
      required this.ar,
      required this.data,
      required this.onLanguage,
      required this.onChanged});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int index = 0;
  @override
  void initState() {
    super.initState();
    final paymentId = Uri.base.queryParameters['payment'];
    if (paymentId != null && paymentId.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => WalletScreen(ar: widget.ar, paymentId: paymentId)));
      });
    }
  }
  @override
  Widget build(BuildContext context) {
    final ar = widget.ar,
        profile = Map<String, dynamic>.from(widget.data['profile']);
    final pages = [
      DiscoverScreen(ar: ar),
      LikesScreen(ar: ar),
      ConversationScreen(ar: ar),
      AccountScreen(ar: ar, data: widget.data, onChanged: widget.onChanged)
    ];
    return Scaffold(
        appBar: AppBar(
            title: Row(children: [
              const Icon(Icons.favorite_border_rounded, color: gold),
              const SizedBox(width: 8),
              Text(tr(ar, 'زواج', 'Zwaj'),
                  style: const TextStyle(fontWeight: FontWeight.w900))
            ]),
            actions: [
              IconButton(
                  tooltip: tr(ar, 'الإشعارات', 'Notifications'),
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                      builder: (_) => NotificationsScreen(ar: ar))),
                  icon: const Icon(Icons.notifications_none)),
              TextButton(
                  onPressed: widget.onLanguage, child: Text(ar ? 'EN' : 'عربي'))
            ]),
        body: !((profile['visible'] == true) &&
                    profile['suspended_at'] == null) &&
                index != 3
            ? empty(ar, 'ملفك غير ظاهر أو موقوف. افتح حسابي لمراجعة إعداداتك.',
                'Your profile is hidden or suspended. Open Account to review settings.')
            : pages[index],
        bottomNavigationBar: NavigationBar(
            selectedIndex: index,
            onDestinationSelected: (v) => setState(() => index = v),
            destinations: [
              NavigationDestination(
                  icon: const Icon(Icons.explore_outlined),
                  selectedIcon: const Icon(Icons.explore),
                  label: tr(ar, 'اكتشف', 'Discover')),
              NavigationDestination(
                  icon: const Icon(Icons.favorite_border),
                  selectedIcon: const Icon(Icons.favorite),
                  label: tr(ar, 'اهتمام', 'Likes')),
              NavigationDestination(
                  icon: const Icon(Icons.chat_bubble_outline),
                  selectedIcon: const Icon(Icons.chat_bubble),
                  label: tr(ar, 'دردشة', 'Chats')),
              NavigationDestination(
                  icon: const Icon(Icons.person_outline),
                  selectedIcon: const Icon(Icons.person),
                  label: tr(ar, 'حسابي', 'Account'))
            ]));
  }
}

class LoadPanel<T> extends StatefulWidget {
  final bool ar;
  final Future<T> Function() load;
  final Widget Function(T, VoidCallback) builder;
  const LoadPanel(
      {super.key, required this.ar, required this.load, required this.builder});
  @override
  State<LoadPanel<T>> createState() => _LoadPanelState<T>();
}

class _LoadPanelState<T> extends State<LoadPanel<T>> {
  late Future<T> future = widget.load();
  void reload() => setState(() => future = widget.load());
  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
      future: future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snapshot.hasError) {
          return Center(
              child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('${snapshot.error}', textAlign: TextAlign.center),
                    FilledButton(
                        onPressed: reload,
                        child: Text(tr(widget.ar, 'إعادة المحاولة', 'Retry')))
                  ])));
        }
        return widget.builder(snapshot.data as T, reload);
      });
}

Future<void> safetyMenu(
    BuildContext context, bool ar, String target, VoidCallback after) async {
  final action = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
            ListTile(
                leading: const Icon(Icons.block),
                title: Text(tr(ar, 'حظر المستخدم', 'Block user')),
                onTap: () => Navigator.pop(ctx, 'block')),
            for (final reason in [
              'harassment',
              'fake_profile',
              'spam',
              'underage',
              'other'
            ])
              ListTile(
                  leading: const Icon(Icons.flag_outlined),
                  title: Text(ar
                      ? {
                          'harassment': 'إبلاغ: مضايقة',
                          'fake_profile': 'إبلاغ: حساب مزيف',
                          'spam': 'إبلاغ: رسائل مزعجة',
                          'underage': 'إبلاغ: قاصر',
                          'other': 'إبلاغ: سبب آخر'
                        }[reason]!
                      : 'Report: $reason'),
                  onTap: () => Navigator.pop(ctx, reason))
          ])));
  if (action == null || !context.mounted) return;
  try {
    if (action == 'block') {
      await Api.post('/trust/block', {'targetId': target});
    } else {
      await Api.post('/trust/report', {'targetId': target, 'reason': action});
    }
    if (context.mounted) {
      notice(context, tr(ar, 'تم تسجيل طلبك', 'Request recorded'));
      after();
    }
  } catch (e) {
    if (context.mounted) notice(context, e.toString());
  }
}

class DiscoverScreen extends StatelessWidget {
  final bool ar;
  const DiscoverScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => LoadPanel<List<RowData>>(
      ar: ar,
      load: () => Api.list('/discovery/recommendations?limit=10'),
      builder: (rows, reload) => RefreshIndicator(
          onRefresh: () async {
            reload();
          },
          child: ListView(padding: const EdgeInsets.all(18), children: [
            Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                    color: emerald, borderRadius: BorderRadius.circular(24)),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(Icons.auto_awesome, color: Color(0xFFE8C98F)),
                      const SizedBox(height: 10),
                      Text(tr(ar, 'ترشيحات مناسبة لك', 'Selected for you'),
                          style: const TextStyle(
                              fontSize: 24,
                              color: Colors.white,
                              fontWeight: FontWeight.bold)),
                      const SizedBox(height: 6),
                      Text(
                          tr(
                              ar,
                              'بناءً على تفضيلات الطرفين. ابدأ بالتعارف حين يكون الاهتمام متبادلاً.',
                              'Based on mutual preferences. Start a conversation when interest is mutual.'),
                          style: const TextStyle(color: Colors.white70))
                    ])),
            const SizedBox(height: 12),
            TodayCard(ar: ar),
            const SizedBox(height: 6),
            Row(children: [
              Expanded(child: title(ar, 'اكتشف اليوم', 'Discover today')),
              IconButton(onPressed: reload, icon: const Icon(Icons.refresh))
            ]),
            if (rows.isEmpty)
              Padding(
                  padding: const EdgeInsets.symmetric(vertical: 55),
                  child: empty(
                      ar,
                      'لا توجد ترشيحات جديدة الآن. حدّث تفضيلاتك أو عد لاحقاً.',
                      'No new matches right now. Update your preferences or check back later.')),
            for (final p in rows)
              Card(
                  child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              CircleAvatar(
                                  radius: 27,
                                  backgroundColor: const Color(0xFFE8EFE9),
                                  child: Text(
                                      s(p['display_name']).isEmpty
                                          ? '?'
                                          : s(p['display_name'])
                                              .characters
                                              .first,
                                      style: const TextStyle(
                                          fontSize: 23, color: emerald))),
                              const SizedBox(width: 12),
                              Expanded(
                                  child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                    Row(children: [
                                      Flexible(
                                          child: Text(
                                              '${p['display_name']}، ${p['age']}',
                                              style: const TextStyle(
                                                  fontSize: 18,
                                                  fontWeight:
                                                      FontWeight.bold))),
                                      if (p['verified'] == true)
                                        const Padding(
                                            padding: EdgeInsets.symmetric(
                                                horizontal: 4),
                                            child: Icon(Icons.verified,
                                                color: emerald, size: 18))
                                    ]),
                                    Text('${p['city']} · ${p['country']}',
                                        style: const TextStyle(
                                            color: Colors.black54))
                                  ])),
                              IconButton(
                                  onPressed: () => safetyMenu(
                                      context, ar, s(p['id']), reload),
                                  icon: const Icon(Icons.more_vert))
                            ]),
                            const SizedBox(height: 12),
                            Chip(
                                avatar: const Icon(Icons.auto_awesome,
                                    size: 16, color: gold),
                                label: Text(tr(
                                    ar,
                                    'درجة الترشيح ${p['recommendation_score']}',
                                    'Match score ${p['recommendation_score']}'))),
                            if (s(p['bio']).isNotEmpty)
                              Padding(
                                  padding:
                                      const EdgeInsets.symmetric(vertical: 8),
                                  child: Text(s(p['bio']))),
                            if (s(p['goals']).isNotEmpty)
                              Text(s(p['goals']),
                                  style:
                                      const TextStyle(color: Colors.black54)),
                            Wrap(spacing: 6, children: [
                              for (final v in p['interests'] as List? ?? [])
                                Chip(label: Text(s(v)))
                            ]),
                            const SizedBox(height: 12),
                            Row(children: [
                              Expanded(
                                  child: FilledButton.icon(
                                      icon: const Icon(Icons.favorite_border),
                                      label: Text(tr(
                                          ar, 'أبدي اهتماماً', 'Show interest')),
                                      onPressed: () async {
                                        final result = await likeWithCoinsFallback(
                                            context, ar, s(p['id']));
                                        if (result != null && context.mounted) {
                                          notice(
                                              context,
                                              result['matched'] == true
                                                  ? tr(
                                                      ar,
                                                      'الاهتمام متبادل! افتح الدردشة.',
                                                      'It is mutual! Open Chats.')
                                                  : tr(ar, 'تم إرسال اهتمامك',
                                                      'Interest sent'));
                                          reload();
                                        }
                                      })),
                              const SizedBox(width: 8),
                              Tooltip(
                                  message: tr(ar, 'اهتمام مميز مع رسالة',
                                      'Priority interest with a note'),
                                  child: OutlinedButton(
                                      onPressed: () async {
                                        final result = await sendPriorityInterest(
                                            context, ar, s(p['id']));
                                        if (result != null && context.mounted) {
                                          notice(
                                              context,
                                              tr(ar, 'تم إرسال اهتمامك المميز',
                                                  'Priority interest sent'));
                                          reload();
                                        }
                                      },
                                      child: const Icon(Icons.star_outline,
                                          color: gold)))
                            ])
                          ])))
          ])));
}

class LikesScreen extends StatelessWidget {
  final bool ar;
  const LikesScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => LoadPanel<RowData>(
      ar: ar,
      load: () => Api.get('/discovery/likes'),
      builder: (data, reload) =>
          ListView(padding: const EdgeInsets.all(20), children: [
            title(ar, 'الاهتمام بك', 'Interested in you'),
            const SizedBox(height: 12),
            Card(
                child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(children: [
                      const Icon(Icons.favorite, color: gold, size: 40),
                      Text('${data['count']}',
                          style: const TextStyle(
                              fontSize: 40,
                              fontWeight: FontWeight.bold,
                              color: emerald)),
                      Text(tr(ar, 'عدد الاهتمامات الحقيقية',
                          'Real interests received'))
                    ]))),
            if (data['locked'] == true)
              Card(
                  child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(children: [
                        const Icon(Icons.lock_outline, color: gold),
                        Text(tr(ar, 'اعرف من أبدى اهتماماً بك مع بريميوم',
                            'See who liked you with Premium')),
                        const SizedBox(height: 12),
                        if ((data['priorityCount'] ?? 0) > 0)
                          Text(tr(ar, 'منها ${data['priorityCount']} اهتمام مميز',
                              '${data['priorityCount']} of them are priority')),
                        const SizedBox(height: 12),
                        FilledButton(
                            onPressed: () => Navigator.push(
                                context,
                                MaterialPageRoute(
                                    builder: (_) => PlansScreen(ar: ar))),
                            child: Text(
                                tr(ar, 'استعرض الاشتراكات', 'Explore plans'))),
                        TextButton.icon(
                            icon: const Icon(Icons.toll, color: gold),
                            onPressed: () async {
                              final r = await spendWithConfirm(
                                  context,
                                  ar,
                                  'reveal_likes_day',
                                  'اعرف من أبدى اهتماماً لمدة يوم؟',
                                  'See who liked you for a day?',
                                  () => Api.post('/coins/reveal-likes',
                                      {'requestId': newRequestId()}));
                              if (r != null) reload();
                            },
                            label: Text(tr(ar, 'أو اكشفهم ليوم بالعملات',
                                'Or reveal for a day with coins')))
                      ]))),
            for (final p in data['people'] as List? ?? [])
              Card(
                  child: ListTile(
                      leading: p['priority'] == true
                          ? const Icon(Icons.star, color: gold)
                          : null,
                      title: Text('${p['display_name']} · ${p['age']}'),
                      subtitle: Text(s(p['note']).isEmpty
                          ? '${p['city']}'
                          : '${p['city']}\n“${p['note']}”'),
                      isThreeLine: s(p['note']).isNotEmpty,
                      trailing: IconButton(
                          icon: const Icon(Icons.favorite_border),
                          onPressed: () async {
                            try {
                              final r = await Api.post(
                                  '/discovery/likes', {'targetId': p['id']});
                              if (context.mounted) {
                                notice(
                                    context,
                                    r['matched'] == true
                                        ? tr(ar, 'تم التوافق. افتح الدردشة.',
                                            'Matched! Open Chats.')
                                        : tr(ar, 'تم', 'Done'));
                                reload();
                              }
                            } catch (e) {
                              if (context.mounted) {
                                notice(context, e.toString());
                              }
                            }
                          }))),
            TextButton(
                onPressed: reload, child: Text(tr(ar, 'تحديث', 'Refresh')))
          ]));
}

class ConversationScreen extends StatelessWidget {
  final bool ar;
  const ConversationScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => LoadPanel<List<RowData>>(
      ar: ar,
      load: () => Api.list('/chat/conversations'),
      builder: (rows, reload) =>
          ListView(padding: const EdgeInsets.all(18), children: [
            Row(children: [
              Expanded(child: title(ar, 'المحادثات', 'Conversations')),
              IconButton(onPressed: reload, icon: const Icon(Icons.refresh))
            ]),
            if (rows.isEmpty)
              Padding(
                  padding: const EdgeInsets.only(top: 70),
                  child: empty(ar, 'تبدأ المحادثة عند الاهتمام المتبادل.',
                      'A chat starts when two people show mutual interest.')),
            for (final c in rows)
              Card(
                  child: ListTile(
                      leading:
                          const CircleAvatar(child: Icon(Icons.person_outline)),
                      title: Text(s(c['peer_name']),
                          style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(
                          c['last_message'] ??
                              tr(ar, 'ابدأ المحادثة', 'Start a conversation'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis),
                      trailing: (c['unread_count'] ?? 0) > 0
                          ? Badge(label: Text('${c['unread_count']}'))
                          : const Icon(Icons.chevron_right),
                      onTap: () async {
                        await Navigator.of(context).push(MaterialPageRoute(
                            builder: (_) =>
                                ChatScreen(ar: ar, conversation: c)));
                        reload();
                      }))
          ]));
}

class ChatScreen extends StatefulWidget {
  final bool ar;
  final RowData conversation;
  const ChatScreen({super.key, required this.ar, required this.conversation});
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final controller = TextEditingController();
  final Map<String, RowData> messages = {};
  RealtimeChannel? channel;
  bool busy = false,
      initial = true,
      more = true,
      loadingOlder = false,
      loadingLatest = false;
  String? error;
  String? pendingId, pendingContent;
  String get cid => s(widget.conversation['id']);
  @override
  void initState() {
    super.initState();
    connect();
    loadLatest();
  }

  void connect() {
    channel = supabase
        .channel('zwaj-chat-$cid')
        .onPostgresChanges(
            event: PostgresChangeEvent.insert,
            schema: 'public',
            table: 'messages',
            filter: PostgresChangeFilter(
                type: PostgresChangeFilterType.eq,
                column: 'conversation_id',
                value: cid),
            callback: (payload) {
              if (mounted) {
                setState(() =>
                    messages[s(payload.newRecord['id'])] = payload.newRecord);
                markRead();
              }
            })
        .subscribe((status, error) {
      if (status == RealtimeSubscribeStatus.subscribed) {
        loadLatest();
      }
    });
  }

  Future<void> markRead() async {
    try {
      await Api.post('/chat/conversations/$cid/read');
    } catch (_) {}
  }

  Future<void> loadLatest() async {
    if (loadingLatest) return;
    loadingLatest = true;
    try {
      final rows = await Api.list('/chat/conversations/$cid/messages?limit=50');
      if (!mounted) return;
      setState(() {
        for (final row in rows) {
          messages[s(row['id'])] = row;
        }
        initial = false;
        error = null;
        if (messages.length <= 50) more = rows.length == 50;
      });
      unawaited(markRead());
    } catch (e) {
      if (mounted) {
        setState(() {
          error = e.toString();
          initial = false;
        });
      }
    } finally {
      loadingLatest = false;
    }
  }

  List<RowData> sorted() {
    final rows = messages.values.toList();
    rows.sort((a, b) {
      final cmp = s(b['created_at']).compareTo(s(a['created_at']));
      return cmp == 0 ? s(b['id']).compareTo(s(a['id'])) : cmp;
    });
    return rows;
  }

  Future<void> older() async {
    if (loadingOlder || messages.isEmpty) return;
    setState(() => loadingOlder = true);
    final last = sorted().last;
    try {
      final query = Uri(queryParameters: {
        'before': s(last['created_at']),
        'beforeId': s(last['id']),
        'limit': '50'
      }).query;
      final rows = await Api.list('/chat/conversations/$cid/messages?$query');
      if (mounted) {
        setState(() {
          for (final row in rows) {
            messages[s(row['id'])] = row;
          }
          more = rows.length == 50;
        });
      }
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => loadingOlder = false);
    }
  }

  Future<void> send() async {
    final content = controller.text.trim();
    if (content.isEmpty || busy) return;
    if (pendingContent != content) {
      pendingContent = content;
      pendingId = const Uuid().v4();
    }
    setState(() => busy = true);
    try {
      final row = await Api.post('/chat/conversations/$cid/messages',
          {'content': content, 'clientMessageId': pendingId});
      if (mounted) {
        setState(() => messages[s(row['id'])] = row);
        if (controller.text.trim() == content) controller.clear();
        pendingContent = null;
        pendingId = null;
      }
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    final c = channel;
    if (c != null) unawaited(supabase.removeChannel(c));
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ar = widget.ar, rows = sorted(), myId = supabase.auth.currentUser?.id;
    return Scaffold(
        appBar:
            AppBar(title: Text(s(widget.conversation['peer_name'])), actions: [
          IconButton(
              tooltip: tr(ar, 'الصورة الشخصية', 'Profile photo'),
              onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => MatchedPhotoScreen(
                          ar: ar, peerId: s(widget.conversation['peer_id'])))),
              icon: const Icon(Icons.image_outlined)),
          IconButton(onPressed: loadLatest, icon: const Icon(Icons.refresh)),
          IconButton(
              onPressed: () => safetyMenu(
                  context,
                  ar,
                  s(widget.conversation['peer_id']),
                  () => Navigator.pop(context)),
              icon: const Icon(Icons.more_vert))
        ]),
        body: SafeArea(
            child: Column(children: [
          Container(
              color: const Color(0xFFE4EDE6),
              padding: const EdgeInsets.all(10),
              width: double.infinity,
              child: Text(
                  tr(ar, 'حافظ على خصوصيتك. لا ترسل المال خارج التطبيق ولا تشارك بيانات حساسة.',
                      'Protect your privacy. Never send money outside the app or share sensitive information.'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12))),
          if (error != null)
            Padding(
                padding: const EdgeInsets.all(10),
                child: Text(error!, style: const TextStyle(color: Colors.red))),
          Expanded(
              child: initial
                  ? const Center(child: CircularProgressIndicator())
                  : rows.isEmpty
                      ? empty(ar, 'ابدأ بتحية محترمة.',
                          'Start with a respectful greeting.')
                      : ListView.builder(
                          reverse: true,
                          padding: const EdgeInsets.all(14),
                          itemCount: rows.length + (more ? 1 : 0),
                          itemBuilder: (context, i) {
                            if (i == rows.length) {
                              return TextButton(
                                  onPressed: loadingOlder ? null : older,
                                  child: Text(
                                      tr(ar, 'رسائل أقدم', 'Older messages')));
                            }
                            final m = rows[i],
                                mine = m['sender_id'] == myId,
                                gift = m['gift_id'] != null;
                            return Align(
                                alignment: mine
                                    ? AlignmentDirectional.centerEnd
                                    : AlignmentDirectional.centerStart,
                                child: Container(
                                    margin:
                                        const EdgeInsets.symmetric(vertical: 4),
                                    constraints: BoxConstraints(
                                        maxWidth:
                                            MediaQuery.sizeOf(context).width *
                                                .76),
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 15, vertical: 12),
                                    decoration: BoxDecoration(
                                        color: gift
                                            ? const Color(0xFFF6EBD3)
                                            : mine
                                                ? emerald
                                                : Colors.white,
                                        border: gift
                                            ? Border.all(color: gold)
                                            : null,
                                        borderRadius:
                                            BorderRadius.circular(17)),
                                    child: Text(s(m['content']),
                                        style: TextStyle(
                                            fontSize: gift ? 17 : null,
                                            fontWeight:
                                                gift ? FontWeight.bold : null,
                                            color: gift
                                                ? emerald
                                                : mine
                                                    ? Colors.white
                                                    : Colors.black87))));
                          })),
          Padding(
              padding: const EdgeInsets.all(10),
              child: Row(children: [
                IconButton(
                    tooltip: tr(ar, 'إرسال هدية', 'Send a gift'),
                    onPressed: error != null
                        ? null
                        : () async {
                            if (await showGiftSheet(context, ar, cid)) {
                              loadLatest();
                            }
                          },
                    icon: const Icon(Icons.card_giftcard, color: gold)),
                Expanded(
                    child: TextField(
                        controller: controller,
                        maxLength: 4000,
                        minLines: 1,
                        maxLines: 4,
                        decoration: InputDecoration(
                            counterText: '',
                            hintText:
                                tr(ar, 'اكتب رسالة…', 'Write a message…')))),
                const SizedBox(width: 8),
                IconButton.filled(
                    onPressed: busy || error != null ? null : send,
                    icon: const Icon(Icons.send))
              ]))
        ])));
  }
}

class AccountScreen extends StatelessWidget {
  final bool ar;
  final RowData data;
  final VoidCallback onChanged;
  const AccountScreen(
      {super.key,
      required this.ar,
      required this.data,
      required this.onChanged});
  @override
  Widget build(BuildContext context) {
    final profile = Map<String, dynamic>.from(data['profile']);
    return ListView(padding: const EdgeInsets.all(20), children: [
      title(ar, 'حسابي', 'My account'),
      Card(
          child: ListTile(
              leading:
                  const CircleAvatar(radius: 26, child: Icon(Icons.person)),
              title: Text(s(profile['display_name']),
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text(profile['verified_at'] != null
                  ? tr(ar, 'حساب موثق', 'Verified')
                  : tr(ar, 'حساب غير موثق', 'Not verified')),
              trailing: IconButton(
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: () async {
                    await Navigator.of(context).push(MaterialPageRoute(
                        builder: (ctx) => ProfileEditor(
                            ar: ar,
                            data: profile,
                            onSaved: () => Navigator.pop(ctx))));
                    onChanged();
                  }))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.tune),
              title: Text(tr(ar, 'تفضيلات شريك الحياة', 'Partner preferences')),
              onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => PreferencesScreen(
                          ar: ar,
                          data: Map<String, dynamic>.from(
                              data['preferences'] ?? {})))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.image_outlined),
              title: Text(tr(ar, 'الصورة والخصوصية', 'Photo privacy')),
              onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => ProfilePhotoScreen(ar: ar))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.verified_outlined),
              title: Text(tr(ar, 'توثيق الحساب', 'Account verification')),
              onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => VerificationScreen(ar: ar))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.workspace_premium, color: gold),
              title:
                  Text(tr(ar, 'العضوية والاشتراكات', 'Membership and plans')),
              onTap: () => Navigator.push(context,
                  MaterialPageRoute(builder: (_) => PlansScreen(ar: ar))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.toll, color: gold),
              title: Text(tr(ar, 'محفظة العملات', 'Coins wallet')),
              onTap: () => Navigator.push(context,
                  MaterialPageRoute(builder: (_) => WalletScreen(ar: ar))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.card_giftcard, color: gold),
              title: Text(tr(ar, 'أرباح الهدايا والسحب', 'Gift earnings and withdrawals')),
              onTap: () => Navigator.push(context,
                  MaterialPageRoute(builder: (_) => EarningsScreen(ar: ar))))),
      Card(
          child: ListTile(
              leading: const Icon(Icons.rocket_launch_outlined, color: gold),
              title: Text(tr(ar, 'تعزيز الظهور لمدة 30 دقيقة',
                  'Boost visibility for 30 minutes')),
              onTap: () async {
                try {
                  await Api.post('/discovery/boost');
                  if (context.mounted) {
                    notice(
                        context, tr(ar, 'تم تفعيل التعزيز', 'Boost activated'));
                  }
                } catch (e) {
                  if (!context.mounted) return;
                  // No membership boosts left: offer one with coins.
                  if (e is ApiException && e.status == 403) {
                    final r = await spendWithConfirm(
                        context,
                        ar,
                        'boost',
                        'تعزيز الظهور بالعملات؟',
                        'Boost with coins?',
                        () => Api.post(
                            '/coins/boost', {'requestId': newRequestId()}));
                    if (r != null && context.mounted) {
                      notice(context,
                          tr(ar, 'تم تفعيل التعزيز', 'Boost activated'));
                    }
                  } else {
                    notice(context, e.toString());
                  }
                }
              })),
      const SizedBox(height: 20),
      OutlinedButton(
          onPressed: () => supabase.auth.signOut(),
          child: Text(tr(ar, 'تسجيل الخروج', 'Sign out')))
    ]);
  }
}

class PreferencesScreen extends StatefulWidget {
  final bool ar;
  final RowData data;
  const PreferencesScreen({super.key, required this.ar, required this.data});
  @override
  State<PreferencesScreen> createState() => _PreferencesScreenState();
}

class _PreferencesScreenState extends State<PreferencesScreen> {
  late RangeValues ages = RangeValues((widget.data['min_age'] ?? 18).toDouble(),
      (widget.data['max_age'] ?? 65).toDouble());
  late Set<String> countries =
      (widget.data['countries'] as List? ?? []).map((e) => s(e)).toSet();
  @override
  Widget build(BuildContext context) {
    final ar = widget.ar;
    return Scaffold(
        appBar: AppBar(title: Text(tr(ar, 'التفضيلات', 'Preferences'))),
        body: ListView(padding: const EdgeInsets.all(20), children: [
          title(ar, 'العمر', 'Age range'),
          Text('${ages.start.round()} – ${ages.end.round()}'),
          RangeSlider(
              values: ages,
              min: 18,
              max: 100,
              divisions: 82,
              onChanged: (v) => setState(() => ages = v)),
          title(ar, 'الدول', 'Countries'),
          Text(tr(ar, 'اتركها فارغة لتشمل جميع الدول.',
              'Leave empty to include all countries.')),
          for (final country in ['JO', 'SA', 'AE'])
            CheckboxListTile(
                title: Text(country),
                value: countries.contains(country),
                onChanged: (v) => setState(() => v == true
                    ? countries.add(country)
                    : countries.remove(country))),
          FilledButton(
              onPressed: () async {
                try {
                  await Api.put('/profiles/preferences', {
                    'minAge': ages.start.round(),
                    'maxAge': ages.end.round(),
                    'countries': countries.toList()
                  });
                  if (context.mounted) Navigator.pop(context);
                } catch (e) {
                  if (context.mounted) notice(context, e.toString());
                }
              },
              child: Text(tr(ar, 'حفظ التفضيلات', 'Save preferences')))
        ]));
  }
}

class VerificationScreen extends StatelessWidget {
  final bool ar;
  const VerificationScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'التوثيق', 'Verification'))),
      body: LoadPanel<RowData>(
          ar: ar,
          load: () => Api.get('/trust/verification'),
          builder: (data, reload) =>
              ListView(padding: const EdgeInsets.all(22), children: [
                const Icon(Icons.verified_user_outlined,
                    color: emerald, size: 70),
                const SizedBox(height: 20),
                title(
                    ar,
                    data['verified'] == true ? 'حسابك موثق' : 'وثّق حسابك',
                    data['verified'] == true
                        ? 'Your account is verified'
                        : 'Verify your account'),
                Text(tr(
                    ar,
                    'التوثيق يعتمد على مراجعة فريق المنصة. لا ترسل وثائق شخصية عبر المحادثات.',
                    'Verification requires a staff review. Do not send identity documents through chats.')),
                const SizedBox(height: 16),
                if (data['request'] != null)
                  Text(tr(ar, 'حالة الطلب: ', 'Request status: ') +
                      s(data['request']['status'])),
                if (data['verified'] != true &&
                    data['request']?['status'] != 'pending')
                  FilledButton(
                      onPressed: () async {
                        try {
                          await Api.post('/trust/verification');
                          reload();
                        } catch (e) {
                          if (context.mounted) notice(context, e.toString());
                        }
                      },
                      child: Text(tr(ar, 'طلب مراجعة', 'Request review')))
              ])));
}

class PlansScreen extends StatelessWidget {
  final bool ar;
  const PlansScreen({super.key, required this.ar});
  Future<RowData> load() async {
    final profile = await Api.get('/profiles/me');
    final country = s(profile['profile']['country']);
    final plans = await Api.list('/subscriptions/plans?country=$country');
    final me = await Api.get('/subscriptions/me');
    final store = await Api.get('/coins/store');
    final canPay = platformName() == 'web' || store['mobilePurchasesEnabled'] == true;
    return {
      'plans': plans,
      ...me,
      'providers': canPay ? (store['providers'] as List? ?? []) : []
    };
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'العضوية', 'Membership'))),
      body: LoadPanel<RowData>(
          ar: ar,
          load: load,
          builder: (data, reload) =>
              ListView(padding: const EdgeInsets.all(18), children: [
                title(ar, 'اختر عضويتك', 'Choose your membership'),
                Text(tr(
                    ar,
                    'الطلبات الحالية تتم بالمراجعة اليدوية؛ لا يتم خصم أي مبلغ داخل التطبيق.',
                    'Requests are reviewed manually; the app does not charge you.')),
                const SizedBox(height: 10),
                Text(tr(ar, 'عضويتك الحالية: ', 'Current membership: ') +
                    s(data['entitlements']['plan_id'])),
                for (final p in data['plans'] as List)
                  Card(
                      child: Padding(
                          padding: const EdgeInsets.all(18),
                          child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(s(p[ar ? 'name_ar' : 'name_en']),
                                    style: const TextStyle(
                                        fontSize: 22,
                                        fontWeight: FontWeight.bold,
                                        color: emerald)),
                                Text(
                                    '${((p['amount_minor'] as num) / ([
                                          1,
                                          10,
                                          100,
                                          1000
                                        ][p['minor_digits'] as int])).toStringAsFixed(p['minor_digits'] as int)} ${p['currency']} / 30d',
                                    style: const TextStyle(
                                        fontSize: 19, color: gold)),
                                const SizedBox(height: 10),
                                Text(tr(ar, '${p['daily_likes']} اهتمام يومياً',
                                    '${p['daily_likes']} interests per day')),
                                if (p['reveal_likes'] == true)
                                  Text(tr(ar, 'معرفة من أبدى اهتماماً',
                                      'See who liked you')),
                                Text(tr(ar, '${p['monthly_boosts']} تعزيز شهري',
                                    '${p['monthly_boosts']} monthly boosts')),
                                Text(p['daily_messages'] == null
                                    ? tr(ar, 'رسائل بلا حدود', 'Unlimited messages')
                                    : tr(ar, '${p['daily_messages']} رسالة يومياً',
                                        '${p['daily_messages']} messages per day')),
                                if (p['id'] != 'free')
                                  Padding(
                                      padding: const EdgeInsets.only(top: 12),
                                      child: FilledButton(
                                          onPressed: () async {
                                            try {
                                              await Api.post(
                                                  '/subscriptions/requests',
                                                  {'planId': p['id']});
                                              if (context.mounted) {
                                                notice(
                                                    context,
                                                    tr(
                                                        ar,
                                                        'تم تسجيل الطلب؛ لم يتم الخصم.',
                                                        'Request recorded; no payment taken.'));
                                                reload();
                                              }
                                            } catch (e) {
                                              if (context.mounted) {
                                                notice(context, e.toString());
                                              }
                                            }
                                          },
                                          child: Text(tr(ar, 'طلب الاشتراك',
                                              'Request membership')))),
                                if (p['id'] != 'free' &&
                                    (data['providers'] as List? ?? []).isNotEmpty)
                                  TextButton.icon(
                                      icon: const Icon(Icons.credit_card),
                                      onPressed: () => startCheckout(
                                          context,
                                          ar,
                                          {'kind': 'plan', 'planId': p['id']},
                                          data['providers'] as List),
                                      label: Text(tr(ar, 'الدفع بالبطاقة',
                                          'Pay by card')))
                              ]))),
                title(ar, 'طلباتك', 'Your requests'),
                for (final r in data['requests'] as List? ?? [])
                  Card(
                      child: ListTile(
                          title: Text('${r['plan_id']}'),
                          subtitle: Text('${r['status']}'),
                          trailing: r['status'] == 'pending'
                              ? TextButton(
                                  onPressed: () async {
                                    try {
                                      await Api.post(
                                          '/subscriptions/requests/cancel',
                                          {'requestId': r['id']});
                                      reload();
                                    } catch (e) {
                                      if (context.mounted) {
                                        notice(context, e.toString());
                                      }
                                    }
                                  },
                                  child: Text(tr(ar, 'إلغاء', 'Cancel')))
                              : null))
              ])));
}

class NotificationsScreen extends StatelessWidget {
  final bool ar;
  const NotificationsScreen({super.key, required this.ar});
  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'الإشعارات', 'Notifications'))),
      body: LoadPanel<List<RowData>>(
          ar: ar,
          load: () => Api.list('/trust/notifications'),
          builder: (rows, reload) =>
              ListView(padding: const EdgeInsets.all(18), children: [
                if (rows.isEmpty)
                  empty(ar, 'لا توجد إشعارات', 'No notifications'),
                for (final row in rows)
                  Card(
                      child: ListTile(
                          leading: Icon(
                              row['read_at'] == null
                                  ? Icons.notifications_active
                                  : Icons.notifications_none,
                              color: emerald),
                          title: Text((ar
                                  ? {
                                      'like': 'اهتمام جديد',
                                      'match': 'توافق جديد',
                                      'message': 'رسالة جديدة',
                                      'verification': 'تحديث التوثيق',
                                      'subscription': 'تحديث العضوية'
                                    }
                                  : {
                                      'like': 'New interest',
                                      'match': 'New match',
                                      'message': 'New message',
                                      'verification': 'Verification update',
                                      'subscription': 'Membership update'
                                    })[row['kind']] ??
                              s(row['kind'])),
                          subtitle: Text(s(row['created_at'])),
                          onTap: () async {
                            try {
                              await Api.post('/trust/notifications/read',
                                  {'id': row['id']});
                              reload();
                            } catch (e) {
                              if (context.mounted) {
                                notice(context, e.toString());
                              }
                            }
                          }))
              ])));
}
