import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

const apiUrl = String.fromEnvironment('API_URL');
const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const supabaseKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');
final supabase = Supabase.instance.client;
typedef RowData = Map<String, dynamic>;

class ApiException implements Exception {
  final int status;
  final String message;
  const ApiException(this.status, this.message);
  @override
  String toString() => message;
}

class Api {
  static Future<dynamic> request(String path,
      {String method = 'GET', RowData? body}) async {
    final session = supabase.auth.currentSession;
    if (session == null) throw const ApiException(401, 'Sign in again.');
    final request = http.Request(method, Uri.parse('$apiUrl/api/v1$path'));
    request.headers.addAll({
      'Authorization': 'Bearer ${session.accessToken}',
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    });
    if (body != null) request.body = jsonEncode(body);
    final response = await http.Response.fromStream(await request.send())
        .timeout(const Duration(seconds: 20));
    final dynamic result = response.body.isEmpty
        ? null
        : jsonDecode(utf8.decode(response.bodyBytes));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiException(
          response.statusCode,
          result is Map
              ? '${result['message'] ?? 'Request failed'}'
              : 'Request failed');
    }
    return result;
  }

  static Future<RowData> get(String path) async =>
      Map<String, dynamic>.from(await request(path));
  static Future<List<RowData>> list(String path) async =>
      (await request(path) as List)
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
  static Future<RowData> post(String path, [RowData? body]) async =>
      Map<String, dynamic>.from(
          await request(path, method: 'POST', body: body ?? {}));
  static Future<RowData> put(String path, RowData body) async =>
      Map<String, dynamic>.from(await request(path, method: 'PUT', body: body));
}
