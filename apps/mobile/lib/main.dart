// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'api.dart';
import 'screens.dart';

const emerald = Color(0xFF123F35);
const cream = Color(0xFFFAF8F3);
const gold = Color(0xFFC6A66B);
void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (apiUrl.isEmpty || supabaseUrl.isEmpty || supabaseKey.isEmpty) {
    runApp(const MaterialApp(
        home: Scaffold(
            body: Center(
                child: Padding(
      padding: EdgeInsets.all(24),
      child: Text(
          'Zwaj setup required: provide API_URL, SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY using --dart-define.'),
    )))));
    return;
  }
  await Supabase.initialize(url: supabaseUrl, publishableKey: supabaseKey);
  runApp(const ZwajApp());
}

class ZwajApp extends StatefulWidget {
  const ZwajApp({super.key});
  @override
  State<ZwajApp> createState() => _ZwajAppState();
}

class _ZwajAppState extends State<ZwajApp> {
  bool ar = true;
  @override
  Widget build(BuildContext context) {
    final colors = ColorScheme.fromSeed(seedColor: emerald, surface: cream).copyWith(secondary: gold);
    return MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'سَكَن | SAKAN',
        locale: Locale(ar ? 'ar' : 'en'),
        supportedLocales: const [Locale('ar'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        theme: ThemeData(
            useMaterial3: true,
            colorScheme: colors,
            scaffoldBackgroundColor: cream,
            appBarTheme: const AppBarTheme(
                backgroundColor: cream, foregroundColor: emerald, elevation: 0),
            cardTheme: const CardThemeData(
                elevation: 0,
                color: Colors.white,
                margin: EdgeInsets.symmetric(vertical: 7)),
            inputDecorationTheme: InputDecorationTheme(
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                    borderSide: BorderSide.none)),
            filledButtonTheme: FilledButtonThemeData(
                style: FilledButton.styleFrom(
                    backgroundColor: emerald,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(
                        vertical: 15, horizontal: 20),
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(15)))),
            navigationBarTheme: const NavigationBarThemeData(
                backgroundColor: Colors.white,
                indicatorColor: Color(0xFFDCE9E0))),
        home: StreamBuilder<AuthState>(
            stream: supabase.auth.onAuthStateChange,
            builder: (context, snapshot) {
              final user = supabase.auth.currentUser;
              return user == null
                  ? AuthScreen(
                      ar: ar, onLanguage: () => setState(() => ar = !ar))
                  : ProfileGate(
                      key: ValueKey(user.id),
                      ar: ar,
                      onLanguage: () => setState(() => ar = !ar));
            }));
  }
}
