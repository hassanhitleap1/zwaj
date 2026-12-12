// ignore_for_file: deprecated_member_use
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'api.dart';
import 'main.dart';
import 'screens.dart';

const bucket = 'profile-photos';
String photoPath(String id) => '$id/avatar.jpg';
Future<Uint8List?> photo(String id) async {
  try {
    return await supabase.storage.from(bucket).download(photoPath(id));
  } on StorageException {
    return null;
  }
}

// Re-encode into a new pixel buffer to avoid exposing EXIF/location metadata.
Uint8List cleanPhoto(Uint8List bytes) {
  final decoded = img.decodeImage(bytes);
  if (decoded == null) throw const FormatException('Unsupported image file');
  final oriented = img.bakeOrientation(decoded);
  final resized = oriented.width > 1024 || oriented.height > 1024
      ? img.copyResize(oriented,
          width: oriented.width >= oriented.height ? 1024 : null,
          height: oriented.height > oriented.width ? 1024 : null)
      : oriented;
  final clean =
      img.Image(width: resized.width, height: resized.height, numChannels: 3);
  img.compositeImage(clean, resized);
  return Uint8List.fromList(img.encodeJpg(clean, quality: 85));
}

class ProfilePhotoScreen extends StatefulWidget {
  final bool ar;
  const ProfilePhotoScreen({super.key, required this.ar});
  @override
  State<ProfilePhotoScreen> createState() => _ProfilePhotoScreenState();
}

class _ProfilePhotoScreenState extends State<ProfilePhotoScreen> {
  bool loading = true, busy = false, shared = false;
  Uint8List? bytes;
  String get id => supabase.auth.currentUser!.id;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final profile = await Api.get('/profiles/me');
      final image = await photo(id);
      if (mounted) {
        setState(() {
          shared = profile['profile']['photo_visibility'] == 'matches';
          bytes = image;
          loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => loading = false);
        notice(context, e.toString());
      }
    }
  }

  Future<void> upload() async {
    final file = await ImagePicker().pickImage(
        source: ImageSource.gallery, maxWidth: 2048, maxHeight: 2048);
    if (file == null || !mounted) return;
    setState(() => busy = true);
    try {
      if (await file.length() > 12 * 1024 * 1024) {
        throw const FormatException('Image is too large');
      }
      final clean = cleanPhoto(await file.readAsBytes());
      await supabase.storage.from(bucket).uploadBinary(photoPath(id), clean,
          fileOptions:
              const FileOptions(contentType: 'image/jpeg', upsert: true));
      if (mounted) setState(() => bytes = clean);
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> visibility(bool value) async {
    setState(() => busy = true);
    try {
      await Api.post('/profiles/photo-visibility',
          {'visibility': value ? 'matches' : 'private'});
      if (mounted) setState(() => shared = value);
    } catch (e) {
      if (mounted) notice(context, e.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> remove() async {
    setState(() => busy = true);
    try {
      await supabase.storage.from(bucket).remove([photoPath(id)]);
      if (mounted) setState(() => bytes = null);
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
        appBar: AppBar(title: Text(tr(ar, 'خصوصية الصورة', 'Photo privacy'))),
        body: loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(padding: const EdgeInsets.all(20), children: [
                CircleAvatar(
                    radius: 70,
                    backgroundColor: const Color(0xFFDCEBE2),
                    foregroundImage: bytes != null ? MemoryImage(bytes!) : null,
                    child: const Icon(Icons.person_outline,
                        color: emerald, size: 64)),
                const SizedBox(height: 20),
                Text(tr(
                    ar,
                    'الصورة خاصة افتراضياً. يمكنك اختيار مشاركتها مع الأشخاص الذين حصل معهم توافق متبادل فقط. تذكّر أنه لا يمكن منع حفظ الصورة خارج التطبيق.',
                    'Your photo is private by default. You may choose to share it only with mutual matches. Remember that saving an image outside the app cannot be prevented.')),
                const SizedBox(height: 16),
                FilledButton(
                    onPressed: busy ? null : upload,
                    child: Text(tr(ar, 'اختيار صورة', 'Choose photo'))),
                if (bytes != null)
                  OutlinedButton(
                      onPressed: busy ? null : remove,
                      child: Text(tr(ar, 'حذف الصورة', 'Delete photo'))),
                SwitchListTile(
                    title: Text(tr(ar, 'مشاركة الصورة مع التوافقات المتبادلة',
                        'Share with mutual matches')),
                    value: shared,
                    onChanged: busy ? null : visibility),
                TextButton(
                    onPressed: busy ? null : load,
                    child: Text(tr(ar, 'تحديث', 'Refresh')))
              ]));
  }
}

class MatchedPhotoScreen extends StatelessWidget {
  final bool ar;
  final String peerId;
  const MatchedPhotoScreen({super.key, required this.ar, required this.peerId});
  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text(tr(ar, 'الصورة الشخصية', 'Profile photo'))),
      body: FutureBuilder<Uint8List?>(
          future: photo(peerId),
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const Center(child: CircularProgressIndicator());
            }
            final data = snapshot.data;
            if (data == null) {
              return empty(
                  ar,
                  'الصورة غير متاحة أو لم يوافق صاحبها على مشاركتها.',
                  'This photo is unavailable or the owner has not shared it.');
            }
            return Center(
                child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Image.memory(data, fit: BoxFit.contain)));
          }));
}
