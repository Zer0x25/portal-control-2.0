import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import Button from "../../../components/ui/Button";
import EmptyState from "../../../components/ui/EmptyState";
import LoadingSpinner from "../../../components/ui/LoadingSpinner";
import { ExclamationTriangleIcon, ShieldCheckIcon } from "../../../components/ui/icons/index";
import AnomalyResolutionModal from "../../time-control/components/AnomalyResolutionModal";
import { ROUTES } from "../../../constants";
import { useBusinessNow } from "../../../hooks/useBusinessNow";
import {
  useTimeRecordMutations,
  useTimeRecordsQuery,
} from "../../../hooks/queries/useTimeRecordsQuery";
import { addBusinessDaysChile, toBusinessDateChile } from "../../../utils/dateUtils";
import { formatDisplayDateTime } from "../../../utils/formatters";
import { groupRecordsByReviewReason } from "../utils/reviewInboxGrouping";
import type { AttendanceRecord, EnrichedTimeRecord } from "../../../types/index";

const REVIEW_RANGES = [
  { id: "7d", label: "7 días", daysAgo: 6 },
  { id: "30d", label: "30 días", daysAgo: 29 },
] as const;
type ReviewRangeId = (typeof REVIEW_RANGES)[number]["id"];

/**
 * Bandeja de revisión del supervisor (spec 146): anomalías físicas y virtuales
 * del período, agrupadas por motivo, con resolución individual reusando el
 * modal de control horario.
 */
const ReviewInboxTab: React.FC = () => {
  const navigate = useNavigate();
  const businessNow = useBusinessNow({ tickMs: null });
  const [rangeId, setRangeId] = useState<ReviewRangeId>("30d");
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);

  const range = REVIEW_RANGES.find((item) => item.id === rangeId) ?? REVIEW_RANGES[1];
  const hasta = toBusinessDateChile(businessNow);
  const desde = addBusinessDaysChile(hasta, -range.daysAgo);

  const {
    data,
    isLoading,
    isError,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useTimeRecordsQuery({
    pageSize: 50,
    filters: { desde, hasta, showAnomalies: true },
  });

  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      void fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError]);

  const records = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);
  const groups = useMemo(() => groupRecordsByReviewReason(records), [records]);
  const total = data?.pages[0]?.total ?? records.length;

  const { resolveAnomalyMutation } = useTimeRecordMutations();

  const handleResolve = async (
    id: string,
    resolution:
      "ABSENCE_MARK" | "SHIFT_HOURS_ACK" | "PERMIT_MARK" | "DAY_OFF_MARK" | "VACATION_MARK",
  ) => {
    await resolveAnomalyMutation.mutateAsync({ id, resolution });
    setSelectedRecord(null);
  };

  const handleEditManually = (record: EnrichedTimeRecord) => {
    navigate(
      `${ROUTES.TIME_CONTROL}?startDate=${record.date}&endDate=${record.date}&show=anomalies`,
    );
  };

  return (
    <div className="space-y-6 pt-4 animate-in fade-in">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-sm font-black text-token-text-primary uppercase italic leading-none">
            Bandeja de revisión
          </h2>
          <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-[0.2em] mt-1.5 italic">
            {`${total} registro(s) por resolver · ${desde} a ${hasta}`}
          </p>
        </div>
        <div
          role="group"
          aria-label="Período de revisión"
          className="flex p-1 bg-token-surface-stripe border border-token-border-technical rounded-md w-full md:w-auto"
        >
          {REVIEW_RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={rangeId === item.id}
              onClick={() => setRangeId(item.id)}
              className={`flex-1 md:flex-none min-h-10 px-4 rounded-sm text-xxs font-black uppercase tracking-widest transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus ${
                rangeId === item.id
                  ? "bg-token-accent-brand text-token-text-onAccent shadow-sm"
                  : "text-token-text-secondary hover:text-token-text-primary"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && records.length === 0 ? (
        <div className="py-12 text-center">
          <div className="inline-block mb-4">
            <LoadingSpinner size="md" variant="default" />
          </div>
          <p className="text-[10px] font-black text-token-text-tertiary uppercase tracking-[0.3em] animate-pulse">
            Cargando anomalías...
          </p>
        </div>
      ) : isError ? (
        <EmptyState
          icon={<ExclamationTriangleIcon />}
          title="Error de carga"
          description="No se pudieron obtener las anomalías del período."
          actionLabel="Reintentar"
          onAction={() => void refetch()}
        />
      ) : records.length === 0 ? (
        <EmptyState
          icon={<ShieldCheckIcon />}
          title="Sin anomalías"
          description="No hay registros por revisar en el período seleccionado."
        />
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.key} aria-labelledby={`review-group-${group.key}`}>
              <h3
                id={`review-group-${group.key}`}
                className="flex items-center gap-2 text-[11px] font-black text-token-text-primary uppercase tracking-wider mb-3"
              >
                <ExclamationTriangleIcon className="w-4 h-4 text-token-status-warning" />
                {group.label}
                <span className="px-2 py-0.5 rounded-full bg-token-status-warning/10 text-token-status-warning-text text-xxs font-black">
                  {group.records.length}
                </span>
              </h3>
              <ul className="space-y-2">
                {group.records.map((record) => (
                  <li key={record.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedRecord(record)}
                      aria-label={`Resolver anomalía de ${record.employeeName} del ${record.date}`}
                      className="w-full flex flex-col gap-1 md:flex-row md:items-center md:justify-between text-left p-4 rounded-md border border-token-border-subtle bg-token-surface-card hover:border-token-status-warning transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus"
                    >
                      <span>
                        <span className="block text-sm font-bold text-token-text-primary">
                          {record.employeeName}
                        </span>
                        <span className="block text-xs text-token-text-secondary">
                          {record.date}
                          {record.employeeArea ? ` · ${record.employeeArea}` : ""}
                        </span>
                      </span>
                      <span className="text-xs text-token-text-secondary tabular-nums">
                        Entrada:{" "}
                        {record.entrada ? formatDisplayDateTime(record.entrada) : "Sin registro"}
                        {" · "}
                        Salida:{" "}
                        {record.salida ? formatDisplayDateTime(record.salida) : "Sin registro"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {isFetchingNextPage && (
            <p role="status" className="text-center text-xs text-token-text-secondary">
              Cargando más anomalías...
            </p>
          )}
        </div>
      )}

      <AnomalyResolutionModal
        isOpen={!!selectedRecord}
        onClose={() => setSelectedRecord(null)}
        record={
          selectedRecord ? ({ ...selectedRecord, scheduleInfo: null } as EnrichedTimeRecord) : null
        }
        onEdit={handleEditManually}
        onResolve={handleResolve}
        isProcessing={resolveAnomalyMutation.isPending}
      />

      <div className="flex justify-end">
        <Button
          variant="secondary"
          onClick={() => void refetch()}
          className="text-[11px] font-bold uppercase tracking-wider"
        >
          Actualizar bandeja
        </Button>
      </div>
    </div>
  );
};

export default ReviewInboxTab;
