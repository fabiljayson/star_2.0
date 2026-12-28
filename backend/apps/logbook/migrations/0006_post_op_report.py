from django.db import migrations, models
from django.db.models import Q


def copy_indication_to_preop(apps, schema_editor):
    """Preserve existing free-text indications under the new split fields."""
    SurgicalProcedure = apps.get_model("logbook", "SurgicalProcedure")
    SurgicalProcedure.objects.exclude(indication="").update(
        indication_preop=models.F("indication")
    )


class Migration(migrations.Migration):

    dependencies = [
        ("logbook", "0005_add_dictation_transcript"),
    ]

    operations = [
        migrations.AddField(
            model_name="surgicalprocedure",
            name="indication_preop",
            field=models.TextField(blank=True),
        ),
        migrations.RunPython(copy_indication_to_preop, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="surgicalprocedure",
            name="indication",
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="indication_postop",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="operative_findings",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="steps_performed",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="anaesthesia_type",
            field=models.CharField(
                blank=True,
                choices=[
                    ("general", "General anaesthesia"),
                    ("spinal", "Spinal anaesthesia"),
                    ("epidural", "Epidural anaesthesia"),
                    ("regional_block", "Regional block"),
                    ("local", "Local anaesthesia"),
                    ("sedation", "Sedation"),
                    ("combined", "Combined anaesthesia"),
                    ("other", "Other"),
                ],
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="anaesthesia_type_other",
            field=models.CharField(blank=True, max_length=120),
        ),
        migrations.AlterField(
            model_name="procedureparticipant",
            name="user",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=models.deletion.PROTECT,
                related_name="procedure_participations",
                to="accounts.user",
            ),
        ),
        migrations.AddField(
            model_name="procedureparticipant",
            name="external_name",
            field=models.CharField(blank=True, max_length=150),
        ),
        migrations.AddField(
            model_name="procedureparticipant",
            name="external_title",
            field=models.CharField(blank=True, max_length=150),
        ),
        migrations.AlterField(
            model_name="procedureparticipant",
            name="role",
            field=models.CharField(
                choices=[
                    ("primary_operator", "Primary operator"),
                    ("assistant", "Assistant"),
                    ("observer", "Observer"),
                    ("anaesthetist", "Anaesthetist"),
                    ("anaesthesia_nurse", "Anaesthesia nurse"),
                ],
                max_length=32,
            ),
        ),
        migrations.RemoveConstraint(
            model_name="procedureparticipant",
            name="uniq_participant_per_procedure",
        ),
        migrations.AddConstraint(
            model_name="procedureparticipant",
            constraint=models.UniqueConstraint(
                condition=Q(user__isnull=False),
                fields=("procedure", "user"),
                name="uniq_participant_per_procedure",
            ),
        ),
    ]
