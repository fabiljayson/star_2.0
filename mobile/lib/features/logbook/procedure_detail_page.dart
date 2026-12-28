import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../core/api_client.dart';
import '../../core/app_session.dart';
import '../../theme.dart';
import '../../widgets/access_denied_view.dart';
import '../../widgets/common.dart';
import 'procedure.dart';

/// Detail of one surgical record: full fields + lifecycle actions.
class ProcedureDetailPage extends StatefulWidget {
  const ProcedureDetailPage({super.key, required this.procedureId});
  final String procedureId;

  @override
  State<ProcedureDetailPage> createState() => _ProcedureDetailPageState();
}

class _ProcedureDetailPageState extends State<ProcedureDetailPage> {
  Procedure? _procedure;
  bool _loading = true;
  bool _working = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    if (context.read<AppSession>().user?.canAccessClinical == true) {
      _load();
    } else {
      _loading = false;
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await context
          .read<AppSession>()
          .api
          .getJson('procedures/${widget.procedureId}/');
      setState(() => _procedure = Procedure.fromJson(
        (data as Map).cast<String, dynamic>(),
      ));
    } on ApiException catch (error) {
      setState(() => _error = error.friendlyMessage);
    } catch (error) {
      setState(() => _error = 'Network problem: $error');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _saveDictationTranscript() async {
    final procedure = _procedure;
    if (procedure == null || _working) return;
    final controller = TextEditingController(text: procedure.dictationTranscript);
    final text = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: StarColors.canvas,
        title: const Text('Simulated dictation transcript'),
        content: SizedBox(
          width: 520,
          child: TextField(
            controller: controller,
            maxLines: 8,
            decoration: const InputDecoration(
              labelText: 'Transcript (simulated)',
              hintText: 'Type or paste dictated text. It will be saved for review; it never replaces clinical fields automatically.',
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, controller.text.trim()), child: const Text('Save transcript')),
        ],
      ),
    );
    if (text == null || text.isEmpty) return;
    if (!mounted) return;
    setState(() => _working = true);
    try {
      final data = await context.read<AppSession>().api.postJson(
        'procedures//dictation/',
        body: {'text': text, 'simulated': true},
      );
      if (!mounted) return;
      setState(() {
        _procedure = Procedure.fromJson({
          ..._procedure!.toJsonForDetailMerge(),
          'dictation_transcript': (data as Map)['text']?.toString() ?? text,
        });
      });
      await _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Dictation transcript saved.')));
      }
    } on ApiException catch (error) {
      if (mounted) showError(context, error);
    } catch (error) {
      if (mounted) showError(context, error);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _submitForReview() async {
    final procedure = _procedure;
    if (procedure == null || _working) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: StarColors.canvas,
        title: const Text('Submit for review?'),
        content: const Text(
          'The record becomes read-only until a reviewer approves it '
          'or sends it back for corrections.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Submit'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    if (!mounted) return;
    setState(() => _working = true);
    try {
      final api = context.read<AppSession>().api;
      final data = await api.postJson('procedures/${widget.procedureId}/submit/');
      if (mounted) {
        setState(() => _procedure = Procedure.fromJson(
          (data as Map).cast<String, dynamic>(),
        ));
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Record submitted for review.')));
      }
    } on ApiException catch (error) {
      if (mounted) showError(context, error);
    } catch (error) {
      if (mounted) showError(context, error);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (context.watch<AppSession>().user?.canAccessClinical != true) {
      return const Scaffold(
        appBar: AppBar(title: Text('Record')),
        body: AccessDeniedView(),
      );
    }
    final procedure = _procedure;
    final canSubmit = procedure != null &&
        (procedure.status == 'draft' || procedure.status == 'returned');
    return Scaffold(
      appBar: AppBar(
        title: Text(procedure?.reference ?? 'Record'),
        actions: [
          if (procedure != null)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Center(child: StatusBadge(status: procedure.status)),
            ),
        ],
      ),
      floatingActionButton: canSubmit
          ? FloatingActionButton.extended(
              onPressed: _working ? null : _submitForReview,
              icon: _working
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.send_outlined),
              label: const Text('Submit'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? ErrorView(message: '$_error', onRetry: _load)
              : procedure == null
                  ? const EmptyView(icon: Icons.search_off, title: 'Record not found')
                  : _buildBody(context, procedure),
    );
  }

  Widget _buildBody(BuildContext context, Procedure procedure) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        StarGlass(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                procedure.procedureName,
                style: Theme.of(context)
                    .textTheme
                    .headlineSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  StatusBadge(status: procedure.status),
                  if (procedure.patientReferenceCode != null)
                    _MetaChip(
                      icon: Icons.badge_outlined,
                      label: 'PR ${procedure.patientReferenceCode!}',
                    ),
                  if (procedure.departmentName != null)
                    _MetaChip(
                        icon: Icons.local_hospital_outlined,
                        label: procedure.departmentName!),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        _Field(title: 'Date', value: procedure.procedureDate),
        _Field(title: 'Category', value: procedure.category),
        _Field(title: 'Indication', value: procedure.indication),
        if (procedure.operatingRoom.isNotEmpty)
          _Field(title: 'Operating room', value: procedure.operatingRoom),
        if (procedure.preoperativeDiagnosis.isNotEmpty)
          _Field(title: 'Preoperative diagnosis', value: procedure.preoperativeDiagnosis),
        if (procedure.procedurePerformed.isNotEmpty)
          _Field(title: 'Procedure performed', value: procedure.procedurePerformed),
        _Field(title: 'Summary', value: procedure.summary),
        if (procedure.status == 'draft' || procedure.status == 'returned')
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: OutlinedButton.icon(
              onPressed: _working ? null : _saveDictationTranscript,
              icon: const Icon(Icons.mic_none_outlined),
              label: Text(procedure.dictationTranscript.isEmpty
                  ? 'Add simulated dictation transcript'
                  : 'Update dictation transcript'),
            ),
          ),
        if (procedure.dictationTranscript.isNotEmpty)
          _Field(title: 'Dictation transcript (simulated/saved)', value: procedure.dictationTranscript),
        if (procedure.author != null)
          _Field(title: 'Author', value: procedure.author!.fullName),
        _Field(title: 'Version', value: 'v${procedure.version}'),
        const SizedBox(height: 8),
      ],
    );
  }
}

class _MetaChip extends StatelessWidget {
  const _MetaChip({required this.icon, required this.label});
  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: StarColors.glassHighlight,
        borderRadius: BorderRadius.circular(StarColors.radiusPill),
        border: Border.all(color: StarColors.glassRim),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: StarColors.textInverseMuted),
          const SizedBox(width: 4),
          Text(label, style: const TextStyle(fontSize: 12)),
        ],
      ),
    );
  }
}

class _Field extends StatelessWidget {
  const _Field({required this.title, required this.value});
  final String title;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title.toUpperCase(),
            style: const TextStyle(
              color: StarColors.textInverseMuted,
              fontSize: 11,
              fontWeight: FontWeight.bold,
              letterSpacing: 1.1,
            ),
          ),
          const SizedBox(height: 2),
          SelectableText(value.isEmpty ? '-' : value),
        ],
      ),
    );
  }
}

