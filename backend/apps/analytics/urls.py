from django.urls import path

from . import views

app_name = "analytics"

urlpatterns = [
    path("surgeon/", views.SurgeonAnalyticsView.as_view(), name="surgeon-analytics"),
    path("cases/<uuid:pk>/flag/", views.CaseFlagView.as_view(), name="case-flag"),
    path("cases/<uuid:pk>/resolve/", views.CaseResolveView.as_view(), name="case-resolve"),
]