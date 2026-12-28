import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:star_mobile/core/api_client.dart';
import 'package:star_mobile/core/app_session.dart';
import 'package:star_mobile/core/session_store.dart';
import 'package:star_mobile/features/dashboard/dashboard_page.dart';
import 'package:star_mobile/features/logbook/logbook_list_page.dart';
import 'package:star_mobile/home_shell.dart';

StarUser _user(String role, {bool isPlatformAdmin = false}) => StarUser(
      id: 'u-1',
      email: 'someone@example.test',
      fullName: 'Some One',
      isVerified: true,
      isPlatformAdmin: isPlatformAdmin,
      roles: [
        {'role': role},
      ],
    );

AppSession _session(
  StarUser user, {
  List<String>? requestLog,
}) {
  final session = AppSession(
    store: SessionStore(storage: MemorySecureStore()),
    clientFactory: (tokens) => ApiClient(
      baseUrl: 'http://test.local/api/v1',
      tokens: tokens,
      httpClient: MockClient((request) async {
        requestLog?.add(request.url.path);
        if (request.url.path.endsWith('notifications/unread-count/')) {
          return http.Response(jsonEncode({'count': 0}), 200);
        }
        return http.Response(jsonEncode({'count': 0, 'results': []}), 200);
      }),
    ),
  );
  session.user = user;
  return session;
}

Widget _wrap(AppSession session, Widget child) => ChangeNotifierProvider<AppSession>
      .value(value: session, child: MaterialApp(home: child));

void main() {
  group('StarUser.canAccessClinical', () {
    test('accepts the clinical roles', () {
      for (final role in [
        'independent_surgeon',
        'trainee',
        'supervisor',
        'examiner',
        'department_manager',
        'institution_admin',
      ]) {
        expect(_user(role).canAccessClinical, isTrue, reason: role);
      }
    });

    test('rejects marketplace roles', () {
      expect(_user('buyer').canAccessClinical, isFalse);
      expect(_user('supplier').canAccessClinical, isFalse);
    });

    test('rejects platform admins, who never open an operative record', () {
      expect(
        _user('platform_admin', isPlatformAdmin: true).canAccessClinical,
        isFalse,
      );
    });
  });

  testWidgets('logbook refuses a buyer without requesting records', (tester) async {
    final requests = <String>[];
    final session = _session(_user('buyer'), requestLog: requests);

    await tester.pumpWidget(_wrap(session, const LogbookListPage()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.textContaining("don't have access"), findsOneWidget);
    expect(requests, isEmpty);
  });

  testWidgets('logbook lists records for a trainee', (tester) async {
    final requests = <String>[];
    final session = _session(_user('trainee'), requestLog: requests);

    await tester.pumpWidget(_wrap(session, const LogbookListPage()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('No records'), findsOneWidget);
    expect(requests.any((path) => path.endsWith('procedures/')), isTrue);
  });

  testWidgets('the shell hides the logbook tab from a supplier', (tester) async {
    final session = _session(_user('supplier'));

    await tester.pumpWidget(_wrap(session, const HomeShell()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Logbook'), findsNothing);
  });

  testWidgets('the dashboard hides surgical records from a supplier',
      (tester) async {
    final requests = <String>[];
    final session = _session(_user('supplier'), requestLog: requests);

    await tester.pumpWidget(_wrap(session, const DashboardPage()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('My surgical records'), findsNothing);
    expect(
      requests.any((path) => path.endsWith('procedures/')),
      isFalse,
      reason: 'a marketplace account must not query clinical records',
    );
  });

  testWidgets('the dashboard keeps surgical records for a trainee',
      (tester) async {
    final session = _session(_user('trainee'));

    await tester.pumpWidget(_wrap(session, const DashboardPage()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('My surgical records'), findsOneWidget);
  });

  testWidgets('the shell shows the logbook tab to a trainee', (tester) async {
    final session = _session(_user('trainee'));

    await tester.pumpWidget(_wrap(session, const HomeShell()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Logbook'), findsWidgets);
  });
}
