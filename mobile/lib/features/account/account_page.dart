import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../core/api_client.dart';
import '../../core/app_session.dart';
import '../../theme.dart';
import '../../widgets/common.dart';

class AccountPage extends StatefulWidget {
  const AccountPage({super.key});

  @override
  State<AccountPage> createState() => _AccountPageState();
}

class _AccountPageState extends State<AccountPage> {
  final _firstName = TextEditingController();
  final _lastName = TextEditingController();
  final _currentPassword = TextEditingController();
  final _newPassword = TextEditingController();
  final _confirmPassword = TextEditingController();
  bool _savingProfile = false;
  bool _changingPassword = false;
  String? _profileMessage;
  String? _passwordMessage;
  String? _profileError;
  String? _passwordError;
  bool _loaded = false;

  @override
  void dispose() {
    _firstName.dispose();
    _lastName.dispose();
    _currentPassword.dispose();
    _newPassword.dispose();
    _confirmPassword.dispose();
    super.dispose();
  }

  void _loadUser() {
    final user = context.read<AppSession>().user;
    if (user == null || _loaded) return;
    final parts = user.fullName.trim().split(RegExp(r'\s+'));
    _firstName.text = parts.isEmpty ? '' : parts.first;
    _lastName.text = parts.length > 1 ? parts.sublist(1).join(' ') : '';
    _loaded = true;
  }

  Future<void> _saveProfile() async {
    setState(() {
      _savingProfile = true;
      _profileError = null;
      _profileMessage = null;
    });
    try {
      final api = context.read<AppSession>().api;
      await api.patchJson('users/me/', {
        'first_name': _firstName.text.trim(),
        'last_name': _lastName.text.trim(),
      });
      if (!mounted) return;
      await context.read<AppSession>().refreshUser();
      if (!mounted) return;
      setState(() => _profileMessage = 'Profile saved.');
    } on ApiException catch (e) {
      if (mounted) setState(() => _profileError = e.friendlyMessage);
    } catch (e) {
      if (mounted) setState(() => _profileError = 'Could not save profile: $e');
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
  }

  Future<void> _changePassword() async {
    final current = _currentPassword.text;
    final next = _newPassword.text;
    final confirm = _confirmPassword.text;
    if (current.isEmpty || next.isEmpty) {
      setState(() => _passwordError = 'Enter your current and new password.');
      return;
    }
    if (next.length < 8) {
      setState(() => _passwordError = 'Use at least 8 characters for the new password.');
      return;
    }
    if (next != confirm) {
      setState(() => _passwordError = 'The new passwords do not match.');
      return;
    }
    setState(() {
      _changingPassword = true;
      _passwordError = null;
      _passwordMessage = null;
    });
    try {
      final api = context.read<AppSession>().api;
      await api.postJson('auth/password/change/', body: {
        'current_password': current,
        'new_password': next,
      });
      if (!mounted) return;
      setState(() => _passwordMessage = 'Password changed. Signing out...');
      await Future<void>.delayed(const Duration(milliseconds: 600));
      if (!mounted) return;
      await context.read<AppSession>().logout();
    } on ApiException catch (e) {
      if (mounted) setState(() => _passwordError = e.friendlyMessage);
    } catch (e) {
      if (mounted) setState(() => _passwordError = 'Could not change password: $e');
    } finally {
      if (mounted) setState(() => _changingPassword = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    _loadUser();
    final session = context.watch<AppSession>();
    final user = session.user;
    return Scaffold(
      appBar: AppBar(title: const Text('Account')),
      body: user == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                StarGlass(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(user.fullName.isEmpty ? user.email : user.fullName,
                          style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
                      const SizedBox(height: 4),
                      Text(user.email, style: const TextStyle(color: StarColors.textInverseMuted)),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final role in user.roleNames) StatusBadge(status: role),
                          if (user.isVerified)
                            const _Pill(label: 'Email verified', color: StarColors.success)
                          else
                            const _Pill(label: 'Email unverified', color: StarColors.warning),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Text('Profile', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                StarGlass(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_profileError != null) ...[
                        ErrorNotice(message: _profileError!),
                        const SizedBox(height: 12),
                      ],
                      if (_profileMessage != null) ...[
                        _SuccessNotice(message: _profileMessage!),
                        const SizedBox(height: 12),
                      ],
                      TextField(
                        controller: _firstName,
                        decoration: const InputDecoration(labelText: 'First name'),
                        textCapitalization: TextCapitalization.words,
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _lastName,
                        decoration: const InputDecoration(labelText: 'Last name'),
                        textCapitalization: TextCapitalization.words,
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: _savingProfile ? null : _saveProfile,
                        child: _savingProfile
                            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                            : const Text('Save profile'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Text('Password', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                StarGlass(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_passwordError != null) ...[
                        ErrorNotice(message: _passwordError!),
                        const SizedBox(height: 12),
                      ],
                      if (_passwordMessage != null) ...[
                        _SuccessNotice(message: _passwordMessage!),
                        const SizedBox(height: 12),
                      ],
                      TextField(
                        controller: _currentPassword,
                        obscureText: true,
                        decoration: const InputDecoration(labelText: 'Current password'),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _newPassword,
                        obscureText: true,
                        decoration: const InputDecoration(labelText: 'New password (min 8 chars)'),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _confirmPassword,
                        obscureText: true,
                        decoration: const InputDecoration(labelText: 'Confirm new password'),
                      ),
                      const SizedBox(height: 16),
                      OutlinedButton(
                        onPressed: _changingPassword ? null : _changePassword,
                        child: _changingPassword
                            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                            : const Text('Change password'),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Changing your password signs you out everywhere for safety.',
                        style: TextStyle(color: StarColors.textInverseMuted, fontSize: 12),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Text('Session', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                StarGlass(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () async {
                          await context.read<AppSession>().logout();
                        },
                        icon: const Icon(Icons.logout),
                        label: const Text('Sign out'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 32),
              ],
            ),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({required this.label, required this.color});
  final String label;
  final Color color;
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(StarColors.radiusPill),
        border: Border.all(color: color.withValues(alpha: 0.55)),
      ),
      child: Text(label, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.bold)),
    );
  }
}

class _SuccessNotice extends StatelessWidget {
  const _SuccessNotice({required this.message});
  final String message;
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: StarColors.success.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(StarColors.radiusMd),
        border: Border.all(color: StarColors.success.withValues(alpha: 0.5)),
      ),
      child: Row(
        children: [
          const Icon(Icons.check_circle_outline, color: StarColors.success, size: 18),
          const SizedBox(width: 8),
          Expanded(child: Text(message, style: const TextStyle(color: StarColors.success, fontSize: 13))),
        ],
      ),
    );
  }
}
