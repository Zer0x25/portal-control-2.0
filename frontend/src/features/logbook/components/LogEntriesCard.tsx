import React, { useState } from "react";
import { ShiftReport, LogbookEntryItem } from "../../../types/index";
import { useAuth } from "../../../hooks/useAuth";
import { useToasts } from "../../../hooks/useToasts";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import Badge from "../../../components/ui/Badge";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";
import { PlusCircleIcon, EditIcon } from "../../../components/ui/icons/index";
import { idFactory } from "../../../utils/idFactory";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import AddNoveltyModal from "./AddNoveltyModal.container";

const getLogEntryContext = (entry: LogbookEntryItem) => {
  const annotation = entry.annotation.replace(/\s+/g, " ").trim();
  const excerpt = annotation.length > 72 ? `${annotation.slice(0, 69)}…` : annotation;
  const context = excerpt ? `: ${excerpt}` : "";
  return `${context} (${entry.time})`;
};

/** Etiqueta accesible del disparador "doble clic en la fila" (reemplaza al botón Editar). */
const getLogEntryEditLabel = (entry: LogbookEntryItem) =>
  `Editar novedad${getLogEntryContext(entry)}`;

type ItemToDelete = { id: string; type: "log" | "supplier"; name: string };

interface LogEntriesCardProps {
  activeShift: ShiftReport;
  onUpdateShift: (updatedShift: ShiftReport) => Promise<void>;
  showLogEntryModal: boolean;
  setShowLogEntryModal: (show: boolean) => void;
}

const LogEntriesCard: React.FC<LogEntriesCardProps> = ({
  activeShift,
  onUpdateShift,
  showLogEntryModal,
  setShowLogEntryModal,
}) => {
  const { currentUser } = useAuth();
  const { addToast } = useToasts();
  const [editingLogEntry, setEditingLogEntry] = useState<LogbookEntryItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<ItemToDelete | null>(null);
  const isMobile = useMediaQuery("(max-width: 768px)");

  const saveLogEntry = async (annotation: string, time: string) => {
    if (!currentUser) return;
    const newEntry: LogbookEntryItem = {
      id: editingLogEntry ? editingLogEntry.id : idFactory.ulid(),
      time: time,
      annotation: annotation,
      timestamp: editingLogEntry ? editingLogEntry.timestamp : Date.now(),
    };

    const updatedLogEntries = editingLogEntry
      ? activeShift.logEntries.map((le) => (le.id === editingLogEntry!.id ? newEntry : le))
      : [...activeShift.logEntries, newEntry];

    const sortedLogEntries = updatedLogEntries.sort((a, b) => a.timestamp - b.timestamp);
    const updatedShift: ShiftReport = {
      ...activeShift,
      logEntries: sortedLogEntries,
      lastModified: Date.now(),
      syncStatus: "pending",
    };

    try {
      await onUpdateShift(updatedShift);
      addToast(editingLogEntry ? "Novedad actualizada." : "Novedad agregada.", "success");

      setShowLogEntryModal(false);
      setEditingLogEntry(null);
    } catch {
      // Error toast already shown by onUpdateShift; keep modal open
    }
  };

  const openEditLogEntryModal = (entry: LogbookEntryItem) => {
    setEditingLogEntry(entry);
    setShowLogEntryModal(true);
  };

  /** Enter/Space sobre la fila abren el editor: doble clic sin depender del mouse. */
  const handleLogEntryRowKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    entry: LogbookEntryItem,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openEditLogEntryModal(entry);
    }
  };

  /** El modal de edición abre la confirmación de borrado sobre la novedad en curso. */
  const handleRequestDeleteFromModal = () => {
    if (!editingLogEntry) return;
    setItemToDelete({
      id: editingLogEntry.id,
      type: "log",
      name: editingLogEntry.annotation.substring(0, 30),
    });
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    const updatedShift: ShiftReport = {
      ...activeShift,
      logEntries: activeShift.logEntries.filter((le) => le.id !== itemToDelete.id),
      removedLogEntryIds: [itemToDelete.id],
      lastModified: Date.now(),
      syncStatus: "pending",
    };
    try {
      await onUpdateShift(updatedShift);
      addToast("Novedad eliminada.", "success");
      setItemToDelete(null);
      setShowLogEntryModal(false);
      setEditingLogEntry(null);
    } catch {
      // Error toast already shown by onUpdateShift
    }
  };

  const renderMobileView = () => (
    <div data-list-group="activity-feed" className="space-y-4 pt-2">
      {activeShift.logEntries.length > 0 ? (
        <ul aria-label="Novedades del turno" className="flex flex-col gap-3">
          {activeShift.logEntries.map((le, index) => (
            <li
              key={le.id}
              style={{ animationDelay: `${Math.min(index, 10) * 50}ms` }}
              className="relative"
            >
              <div
                role="button"
                tabIndex={0}
                onDoubleClick={() => openEditLogEntryModal(le)}
                onKeyDown={(event) => handleLogEntryRowKeyDown(event, le)}
                title={getLogEntryEditLabel(le)}
                aria-label={getLogEntryEditLabel(le)}
                className="relative p-5 rounded-sm bg-token-surface-card border border-token-border-technical group shadow-sm cursor-pointer transition-colors hover:bg-token-surface-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-token-accent-brand animate-in fade-in slide-in-from-bottom-2"
              >
                <div className="flex justify-between items-start mb-3">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="primary"
                      size="sm"
                      fontMono
                      className="bg-token-accent-brand/10 text-token-accent-brand border-token-accent-brand/20"
                    >
                      {le.time}
                    </Badge>
                  </div>
                  <EditIcon className="w-3.5 h-3.5 text-token-text-tertiary opacity-60" />
                </div>

                <p className="typo-list-note text-token-text-primary whitespace-pre-wrap">
                  {le.annotation}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="py-12 text-center bg-token-surface-stripe rounded-sm border border-token-border-technical p-4">
          <p className="typo-list-secondary text-token-text-tertiary uppercase">
            Sin registros operativos en este turno
          </p>
        </div>
      )}
    </div>
  );

  const renderDesktopView = () => (
    <div
      data-list-group="activity-feed"
      className="overflow-hidden rounded-sm border border-token-border-technical bg-token-surface-card"
    >
      {activeShift.logEntries.length > 0 ? (
        <table
          data-list-group="activity-feed"
          data-testid="data-table"
          className="min-w-full border-separate border-spacing-0"
        >
          <thead>
            <tr className="bg-token-surface-stripe">
              <th className="px-6 py-4 text-left border-b border-token-border-technical typo-list-header text-token-text-tertiary">
                Hora
              </th>
              <th className="px-6 py-4 text-left border-b border-token-border-technical typo-list-header text-token-text-tertiary">
                Anotación Operativa
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-token-border-subtle">
            {activeShift.logEntries.map((le) => (
              <tr
                key={le.id}
                role="button"
                tabIndex={0}
                onDoubleClick={() => openEditLogEntryModal(le)}
                onKeyDown={(event) => handleLogEntryRowKeyDown(event, le)}
                title={getLogEntryEditLabel(le)}
                aria-label={getLogEntryEditLabel(le)}
                className="group hover:bg-token-accent-brand/2 transition-colors cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-token-accent-brand"
              >
                <td className="px-6 py-4 whitespace-nowrap typo-list-value text-token-accent-brand w-24 flex items-center gap-2">
                  <EditIcon className="w-3.5 h-3.5 text-token-text-tertiary opacity-60" />
                  {le.time}
                </td>
                <td className="px-6 py-4 typo-list-note text-token-text-primary">
                  {le.annotation}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="py-12 text-center text-token-text-tertiary font-semibold text-[12px] bg-token-surface-stripe p-4 uppercase tracking-wider">
          No hay novedades registradas en este turno.
        </div>
      )}
    </div>
  );

  return (
    <>
      <Card className="p-0! flex flex-col overflow-hidden bg-token-surface-card border border-token-border-technical rounded-sm shadow-sm relative">
        <div className="p-6 pb-0 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-1 h-8 bg-token-accent-brand rounded-full" />
            <div>
              <h2 className="text-lg font-bold text-token-text-primary tracking-tight uppercase leading-none">
                Bitácora de Novedades
              </h2>
              <p className="typo-list-secondary text-token-text-tertiary uppercase mt-1.5">
                Registro de eventos críticos del turno
              </p>
            </div>
          </div>

          {!isMobile && (
            <Button
              onClick={() => setShowLogEntryModal(true)}
              variant="primary"
              size="sm"
              className="px-6 py-2.5 bg-token-accent-brand text-token-text-onAccent! font-bold uppercase text-[11px] tracking-widest rounded-sm shadow-md shadow-token-accent-brand/10"
            >
              <PlusCircleIcon className="w-4 h-4" />
              Ingresar Novedad
            </Button>
          )}
        </div>

        <div className="p-4 sm:p-6 flex-1">
          {isMobile ? renderMobileView() : renderDesktopView()}
        </div>
      </Card>
      <AddNoveltyModal
        isOpen={showLogEntryModal}
        onClose={() => {
          setShowLogEntryModal(false);
          setEditingLogEntry(null);
        }}
        onSave={saveLogEntry}
        isEditing={!!editingLogEntry}
        onRequestDelete={editingLogEntry ? handleRequestDeleteFromModal : undefined}
        initialText={editingLogEntry?.annotation}
        initialTime={editingLogEntry?.time}
      />
      {itemToDelete && (
        <ConfirmationModal
          isOpen={true}
          onClose={() => setItemToDelete(null)}
          onConfirm={handleConfirmDelete}
          title="Confirmar Eliminación"
          message={`¿Eliminar la novedad "${itemToDelete.name}..."?`}
          confirmText="Sí, Eliminar"
          confirmVariant="danger"
        />
      )}
    </>
  );
};

export default LogEntriesCard;
