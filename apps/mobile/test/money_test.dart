import 'package:flutter_test/flutter_test.dart';
import 'package:zwaj/money.dart';

void main() {
  test('money formatting uses each currency\'s decimals', () {
    expect(formatMinor(1990, 3, 'JOD'), '1.990 JOD');
    expect(formatMinor(3900, 2, 'SAR'), '39.00 SAR');
    expect(jod(4500), '4.500 JOD');
  });
  test('coin labels are bilingual', () {
    expect(costLabel(false, 'priority_like'), 'Priority interest with a note');
    expect(costLabel(true, 'boost'), 'تعزيز الظهور 30 دقيقة');
    expect(reasonLabel(false, 'spend', 'extra_like'), 'Extra like after the daily limit');
    expect(reasonLabel(false, 'checkin', ''), 'Daily check-in');
  });
  test('request ids are unique UUIDs', () {
    final a = newRequestId(), b = newRequestId();
    expect(a, isNot(b));
    expect(RegExp(r'^[0-9a-f-]{36}$').hasMatch(a), isTrue);
  });
}
