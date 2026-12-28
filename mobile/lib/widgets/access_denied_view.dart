import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Refusal shown when a screen's workspace role is missing.
///
/// The tabs hide sections a user cannot use, but a pushed route or a stale
/// session must land on an explicit refusal instead of an empty list.
class AccessDeniedView extends StatelessWidget {
  const AccessDeniedView({
    super.key,
    this.title = "You don't have access to this workspace",
    this.message =
        'Your account does not hold the role this screen requires. '
        'Ask an administrator for access.',
  });

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.lock_outline, size: 40, color: StarColors.primary),
            const SizedBox(height: 12),
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(color: StarColors.textInverseMuted),
            ),
          ],
        ),
      ),
    );
  }
}
