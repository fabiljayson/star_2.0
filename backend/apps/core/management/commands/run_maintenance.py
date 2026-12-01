"""Run the recurring housekeeping tasks in one scheduler invocation.

The deployment units in ``deploy/systemd/`` call this command; keeping the
sequence in code means the order cannot drift from the documentation and a
failure in one task still lets the others run before the process exits
non-zero.
"""

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

TASKS: tuple[str, ...] = (
    "expire_marketplace_orders",
    "expire_marketplace_subscriptions",
    "purge_expired_reports",
)


class Command(BaseCommand):
    help = (
        "Run the recurring maintenance tasks: cancel unpaid orders past their "
        "payment window, expire lapsed seller subscriptions, and delete expired "
        "report artifacts."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--skip",
            action="append",
            default=[],
            choices=TASKS,
            metavar="TASK",
            help="Skip one task (repeatable). Available: " + ", ".join(TASKS) + ".",
        )

    def handle(self, *args, **options):
        skipped = set(options["skip"])
        failures: list[tuple[str, str]] = []

        for task in TASKS:
            if task in skipped:
                self.stdout.write(f"Skipping {task}.")
                continue
            self.stdout.write(f"Running {task}…")
            try:
                call_command(task)
            except Exception as exc:  # noqa: BLE001 - report, keep going
                failures.append((task, str(exc) or type(exc).__name__))
                self.stderr.write(self.style.ERROR(f"{task} failed: {exc}"))

        if failures:
            summary = "; ".join(f"{task}: {reason}" for task, reason in failures)
            raise CommandError(f"{len(failures)} maintenance task(s) failed — {summary}")

        self.stdout.write(self.style.SUCCESS("Maintenance complete."))
