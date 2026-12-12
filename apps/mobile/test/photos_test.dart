import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:zwaj/photos.dart';

void main() {
  test('photo path is scoped and photo is normalized to JPEG', () {
    expect(photoPath('member'), 'member/avatar.jpg');
    final image = img.Image(width: 1200, height: 600, numChannels: 3);
    final clean = cleanPhoto(Uint8List.fromList(img.encodePng(image)));
    final jpeg = img.decodeJpg(clean);
    expect(jpeg!.width, 1024);
    expect(jpeg.height, 512);
  });
  test('reject invalid photo data', () {
    expect(
        () => cleanPhoto(Uint8List.fromList([0, 1, 2])), throwsFormatException);
  });
}
