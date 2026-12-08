# Generated manually for quality/flagging analytics fields.

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("logbook", "0003_add_procedure_structured_fields"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="surgicalprocedure",
            name="flag_reason",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="flag_resolution",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="flag_resolved_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="flagged_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="flagged_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="flagged_procedures",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="surgicalprocedure",
            name="is_flagged",
            field=models.BooleanField(db_index=True, default=False),
        ),
    ]