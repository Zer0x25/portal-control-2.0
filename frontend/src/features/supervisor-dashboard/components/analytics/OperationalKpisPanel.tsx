import React, { useState } from "react";
import EmptyState from "../../../../components/ui/EmptyState";
import LoadingSpinner from "../../../../components/ui/LoadingSpinner";
import { ExclamationTriangleIcon } from "../../../../components/ui/icons/index";
import { WidgetContainer } from "../../../dashboard/components/ui/WidgetContainer";
import { useOperationalKpis } from "../../hooks/useOperationalKpis";
import { REVIEW_GROUP_LABELS } from "../../utils/reviewInboxGrouping";
import type { OperationalCount } from "../../../../types/kpi-api";

const RANGES = [
  { id: "7d", label: "7 días", daysAgo: 6 },
  { id: "30d", label: "30 días", daysAgo: 29 },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const REJECTION_LABELS: Record<string, string> = {
  ON_LEAVE: "Licencia, vacaciones o permiso vigente",
  PUNCH_COOLDOWN: "Doble marcación muy rápida",
  ALREADY_PUNCHED_IN: "Entrada ya registrada",
  ALREADY_PUNCHED_OUT: "Jornada ya cerrada",
  WORKDAY_FINISHED: "Jornada ya cerrada",
  ALREADY_BREAK_STARTED: "Colación ya iniciada",
  ALREADY_BREAK_FINISHED: "Colación ya finalizada",
  NO_BREAK_STARTED: "Sin colación iniciada",
  NO_ENTRY_RECORDED: "Sin entrada previa",
  EMPLOYEE_NOT_FOUND: "Empleado no encontrado",
  EMPLOYEE_INACTIVE: "Empleado inactivo",
  ACCOUNTING_LOCKED: "Período contable cerrado",
  PUNCH_ERROR: "Error interno",
};

const ABSENCE_LABELS: Record<string, string> = {
  Vacaciones: "Vacaciones",
  LicenciaMedica: "Licencia médica",
  PermisoEspecial: "Permiso especial",
  Feriado: "Feriado",
  DiaLibre: "Día libre",
};

const labelFor = (labels: Record<string, string>, key: string) => labels[key] ?? key;

const CountList: React.FC<{ items: OperationalCount[]; labels: Record<string, string> }> = ({
  items,
  labels,
}) =>
  items.length === 0 ? (
    <p className="text-xs text-token-text-secondary">Sin registros en el período.</p>
  ) : (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li
          key={item.key}
          className="flex items-center justify-between gap-3 text-xs text-token-text-secondary"
        >
          <span>{labelFor(labels, item.key)}</span>
          <span className="font-black tabular-nums text-token-text-primary">{item.count}</span>
        </li>
      ))}
    </ul>
  );

const StatCard: React.FC<{ title: string; value: number; children: React.ReactNode }> = ({
  title,
  value,
  children,
}) => (
  <div className="p-4 rounded-md border border-token-border-subtle bg-token-surface-card space-y-3">
    <div className="flex items-baseline justify-between gap-2">
      <h3 className="text-[11px] font-black text-token-text-tertiary uppercase tracking-wider">
        {title}
      </h3>
      <span className="text-xl font-black tabular-nums text-token-text-primary">{value}</span>
    </div>
    {children}
  </div>
);

/** Panel de KPIs operativos en Analytics (spec 147). */
const OperationalKpisPanel: React.FC = () => {
  const [rangeId, setRangeId] = useState<RangeId>("30d");
  const range = RANGES.find((item) => item.id === rangeId) ?? RANGES[1];
  const { data, isLoading, isError, refetch } = useOperationalKpis(range.daysAgo);

  return (
    <WidgetContainer title="KPIs operativos">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-token-text-secondary">
            Rechazos de marcación, jornadas abiertas, multi-tramo, ausencias y motivos de revisión
            del período.
          </p>
          <div
            role="group"
            aria-label="Período de KPIs operativos"
            className="flex p-1 bg-token-surface-stripe border border-token-border-technical rounded-md w-full md:w-auto"
          >
            {RANGES.map((item) => (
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

        {isLoading ? (
          <div className="py-10 text-center">
            <div className="inline-block mb-4">
              <LoadingSpinner size="md" variant="default" />
            </div>
            <p className="text-[10px] font-black text-token-text-tertiary uppercase tracking-[0.3em] animate-pulse">
              Cargando KPIs operativos...
            </p>
          </div>
        ) : isError || !data ? (
          <EmptyState
            icon={<ExclamationTriangleIcon />}
            title="Error de carga"
            description="No se pudieron obtener los KPIs operativos del período."
            actionLabel="Reintentar"
            onAction={() => void refetch()}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <StatCard title="Rechazos de marcación" value={data.punchRejections.total}>
              <CountList items={data.punchRejections.byReason} labels={REJECTION_LABELS} />
            </StatCard>

            <StatCard
              title={`Abiertas > ${data.longOpenShifts.thresholdHours} h`}
              value={data.longOpenShifts.count}
            >
              {data.longOpenShifts.examples.length === 0 ? (
                <p className="text-xs text-token-text-secondary">Sin jornadas abiertas largas.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.longOpenShifts.examples.map((example) => (
                    <li
                      key={`${example.employeeId}-${example.date}-${example.entrada}`}
                      className="flex items-center justify-between gap-3 text-xs text-token-text-secondary"
                    >
                      <span>
                        {example.employeeName} · {example.date}
                      </span>
                      <span className="font-black tabular-nums text-token-text-primary">
                        {example.openHours} h
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </StatCard>

            <StatCard title="Días multi-tramo" value={data.multiTramoDays.count}>
              {data.multiTramoDays.examples.length === 0 ? (
                <p className="text-xs text-token-text-secondary">Sin días con más de un tramo.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.multiTramoDays.examples.map((example) => (
                    <li
                      key={`${example.employeeId}-${example.date}`}
                      className="flex items-center justify-between gap-3 text-xs text-token-text-secondary"
                    >
                      <span>
                        {example.employeeName} · {example.date}
                      </span>
                      <span className="font-black tabular-nums text-token-text-primary">
                        {example.records} registros
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </StatCard>

            <StatCard
              title="Ausencias por tipo"
              value={data.absencesByKind.reduce((sum, item) => sum + item.count, 0)}
            >
              <CountList items={data.absencesByKind} labels={ABSENCE_LABELS} />
            </StatCard>

            <StatCard
              title="Motivos de revisión"
              value={data.reviewReasons.reduce((sum, item) => sum + item.count, 0)}
            >
              <CountList items={data.reviewReasons} labels={REVIEW_GROUP_LABELS} />
            </StatCard>
          </div>
        )}
      </div>
    </WidgetContainer>
  );
};

export default OperationalKpisPanel;
