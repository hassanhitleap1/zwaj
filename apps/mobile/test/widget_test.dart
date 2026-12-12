// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:zwaj/screens.dart';

void main() {
  testWidgets('Bilingual sign-in and registration', (tester) async {
    await tester.pumpWidget(
        MaterialApp(home: AuthScreen(ar: false, onLanguage: () {})));
    expect(find.text('Welcome back'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
    await tester.tap(find.text('New here? Register'));
    await tester.pump();
    expect(find.text('Start your journey'), findsOneWidget);
    expect(find.text('Create account'), findsOneWidget);
    await tester.pumpWidget(MaterialApp(
        home: AuthScreen(
            key: const ValueKey('ar'), ar: true, onLanguage: () {})));
    expect(find.text('تسجيل الدخول'), findsOneWidget);
  });
  test('date formatting and localization', () {
    expect(dateOnly(DateTime(1995, 4, 5)), '1995-04-05');
    expect(tr(true, 'زواج', 'Zwaj'), 'زواج');
    expect(tr(false, 'زواج', 'Zwaj'), 'Zwaj');
  });
}
