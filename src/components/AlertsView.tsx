import { Bell, BellOff, BellRing, CheckCheck, RefreshCw } from 'lucide-react';
import { AlertType, type EpisodeAlert, type KdramaItem } from '../types/kdrama';
import { formatRelativeFrench, formatShortFrenchDate, hoursUntilNextDailySync } from '../utils/notifications';

interface AlertsViewProps {
  alerts: EpisodeAlert[];
  dramas: KdramaItem[];
  notificationPermission: NotificationPermission | 'unsupported';
  lastSyncAt: string;
  syncIntervalDays: number;
  isSyncing: boolean;
  onEnableBrowserNotifications: () => void;
  onSendTestNotification: () => void;
  onMarkAlertRead: (alertId: string) => void;
  onMarkAllRead: () => void;
  onTriggerSync: () => void;
  onSelectDramaById: (dramaId: string) => void;
  onOpenAlert: (alert: EpisodeAlert) => void;
}

const ALERT_TYPE_LABEL: Record<AlertType, string> = {
  [AlertType.NEW_EPISODE]: 'Nouvel épisode',
  [AlertType.UPCOMING_RELEASE]: 'Sortie à venir',
  [AlertType.AI_SYNC]: 'Mise à jour',
  [AlertType.COMPLETED_MILESTONE]: 'Objectif atteint',
};

export function AlertsView({
  alerts,
  dramas,
  notificationPermission,
  lastSyncAt,
  isSyncing,
  onEnableBrowserNotifications,
  onSendTestNotification,
  onMarkAlertRead,
  onMarkAllRead,
  onTriggerSync,
  onSelectDramaById,
  onOpenAlert,
}: AlertsViewProps) {
  const unreadCount = alerts.filter((a) => !a.isRead).length;
  const remainingHours = hoursUntilNextDailySync(lastSyncAt);
  const upcomingDramas = dramas.filter((d) => d.airStatus === 'ongoing' || d.airStatus === 'upcoming');

  return (
    <div className="space-y-8">
      {/* Header & actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F6]">
            Alertes et sorties
          </h1>
          <p className="text-sm text-[#9CA3B4] mt-1">
            {unreadCount > 0
              ? `${unreadCount} notification${unreadCount > 1 ? 's' : ''} non lue${unreadCount > 1 ? 's' : ''}`
              : 'Toutes vos alertes sont à jour'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-sm font-medium text-[#F4F4F6] transition-colors whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4" />
              Tout lire
            </button>
          ) : null}
          {notificationPermission === 'granted' ? (
            <button
              type="button"
              onClick={onSendTestNotification}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-sm font-medium text-[#F4F4F6] transition-colors whitespace-nowrap"
            >
              <BellRing className="w-4 h-4 text-[#E04F5F]" />
              Tester une alerte
            </button>
          ) : notificationPermission !== 'unsupported' ? (
            <button
              type="button"
              onClick={onEnableBrowserNotifications}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] text-sm font-medium text-white transition-colors whitespace-nowrap"
            >
              <Bell className="w-4 h-4" />
              Activer les notifications
            </button>
          ) : null}
        </div>
      </div>

      {/* Daily sync schedule card */}
      <section className="rounded-2xl bg-[#161922] border border-white/[0.08] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F4F4F6]">
            Actualisation quotidienne (3 mois)
          </h2>
          <p className="text-sm text-[#9CA3B4]">
            Dernière sync :{' '}
            <span className="text-[#F4F4F6] font-mono tabular-nums">
              {lastSyncAt ? formatShortFrenchDate(lastSyncAt) : 'En attente'}
            </span>
            <span aria-hidden="true"> · </span>
            {remainingHours === 0 ? (
              <span className="text-[#E04F5F] font-medium">Mise à jour prête</span>
            ) : (
              <span className="font-mono tabular-nums">Prochaine dans {remainingHours} h</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onTriggerSync}
          disabled={isSyncing}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 text-sm font-medium text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-[#E04F5F]' : ''}`} />
          {isSyncing ? 'Actualisation…' : 'Actualiser maintenant'}
        </button>
      </section>

      {/* Browser notification denied note */}
      {notificationPermission === 'denied' ? (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-sm text-[#9CA3B4]">
          <BellOff className="w-5 h-5 shrink-0 mt-0.5 text-[#9CA3B4]" />
          <p>
            Les notifications système sont bloquées dans votre navigateur. Vos alertes restent visibles ici à
            chaque ouverture de l’application.
          </p>
        </div>
      ) : null}

      {/* Alerts timeline */}
      <section className="space-y-2">
        <h2 className="font-display text-base font-semibold text-[#F4F4F6] mb-3">Fil des notifications</h2>
        {alerts.length === 0 ? (
          <div className="py-12 text-center rounded-2xl bg-[#161922] border border-white/[0.06] text-sm text-[#9CA3B4]">
            Aucune alerte pour le moment. Activez la cloche sur vos séries suivies.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07] rounded-2xl bg-[#161922] border border-white/[0.08] overflow-hidden">
            {alerts.map((alert) => (
              <button
                key={alert.alertId}
                type="button"
                onClick={() => {
                  onMarkAlertRead(alert.alertId);
                  onOpenAlert(alert);
                }}
                className={`w-full text-left px-5 py-4 flex items-start justify-between gap-4 transition-colors hover:bg-white/[0.04] min-h-[68px] ${
                  alert.isRead ? 'opacity-70' : ''
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#9CA3B4]">
                    <span className={alert.isRead ? '' : 'text-[#E04F5F] font-medium'}>
                      {ALERT_TYPE_LABEL[alert.type]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{alert.dramaTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatRelativeFrench(alert.createdDate)}
                    </span>
                  </div>
                  <p className="text-[15px] font-medium text-[#F4F4F6]">{alert.title}</p>
                  <p className="text-sm text-[#9CA3B4] leading-relaxed">{alert.message}</p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0 mt-1">
                  {!alert.isRead ? (
                    <span className="text-xs font-medium text-[#E04F5F]">Nouveau</span>
                  ) : null}
                  <span className="text-[11px] text-[#9CA3B4] whitespace-nowrap">
                    {alert.type === AlertType.AI_SYNC ? 'Voir la liste' : 'Ouvrir'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Ongoing & upcoming calendar */}
      {upcomingDramas.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-[#F4F4F6]">À surveiller prochainement</h2>
          <div className="divide-y divide-white/[0.07] rounded-2xl bg-[#161922] border border-white/[0.08] overflow-hidden">
            {upcomingDramas.map((drama) => (
              <button
                key={drama.dramaId}
                type="button"
                onClick={() => onSelectDramaById(drama.dramaId)}
                className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.04] transition-colors min-h-[60px]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F4F4F6] truncate">{drama.title}</p>
                  <p className="text-xs text-[#9CA3B4] truncate">
                    {drama.airStatus === 'ongoing' ? 'En cours' : 'À venir'} · {drama.platform} ·{' '}
                    {drama.airDay}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#D9A441] shrink-0">
                  {drama.nextEpisodeDate ? formatShortFrenchDate(drama.nextEpisodeDate) : drama.airDay}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
