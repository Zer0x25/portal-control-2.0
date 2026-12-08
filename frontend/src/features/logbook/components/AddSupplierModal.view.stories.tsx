import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn, userEvent, expect, within } from "storybook/test";
import AddSupplierModal from "./AddSupplierModal.view";

const meta = {
  id: "certified-features-logbook-components-add-supplier-modal",
  title: "Design System/features/logbook/components/Add/Supplier/Modal",
  component: AddSupplierModal,
  args: {
    isOpen: true,
    onClose: fn(),
    isEditing: false,
    values: {
      entryType: "provider",
      arrivalMode: "vehicle",
      licensePlate: "AB-CD-12",
      driverName: "Juan Pérez",
      paxCount: 2,
      company: "Transportes Sur",
      reason: "Mantención",
      time: "08:30",
    },
    getError: () => undefined,
    handleEntryTypeChange: fn(),
    handleArrivalModeChange: fn(),
    handleLicensePlateChange: fn(),
    handleDriverNameChange: fn(),
    handleCompanyChange: fn(),
    handleReasonChange: fn(),
    handlePaxCountChange: fn(),
    handleTimeChange: fn(),
    isTimePickerOpen: false,
    openTimePicker: fn(),
    closeTimePicker: fn(),
    isSubmitting: false,
    formProps: {
      id: "supplier-story",
      noValidate: true,
      onSubmit: fn(),
      "data-app-form": "storybook",
    },
  },
  argTypes: {
    isOpen: { control: "boolean" },
    isEditing: { control: "boolean" },
    isTimePickerOpen: { control: "boolean" },
    isSubmitting: { control: "boolean" },
  },
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component: "Archivo certificado: src/features/logbook/components/AddSupplierModal.view.tsx",
      },
    },
  },
} satisfies Meta<typeof AddSupplierModal>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

export const PedestrianVisitor: Story = {
  args: {
    isEditing: true,
    values: {
      entryType: "visit",
      arrivalMode: "pedestrian",
      licensePlate: "",
      driverName: "María González",
      paxCount: 0,
      company: "Inspección Externa",
      reason: "Auditoría de seguridad",
      time: "10:15",
    },
  },
};

/** La edición expone el borrado a la izquierda de la fila de acciones, solo icono. */
export const EditingEntryRequestsDeletion: Story = {
  args: {
    isEditing: true,
    onRequestDelete: fn(),
    values: {
      entryType: "provider",
      arrivalMode: "vehicle",
      licensePlate: "AB-CD-12",
      driverName: "Juan Pérez",
      paxCount: 2,
      company: "Transportes Sur",
      reason: "Mantención",
      time: "08:30",
    },
  },
  play: async ({ canvasElement, args }) => {
    // CinematicModal vuela en portal a body: el scope es todo el documento.
    const modal = within(canvasElement.ownerDocument.body);
    await userEvent.click(modal.getByRole("button", { name: "Eliminar registro" }));
    await expect(args.onRequestDelete).toHaveBeenCalled();
  },
};

export const Submitting: Story = {
  args: {
    isSubmitting: true,
  },
};
