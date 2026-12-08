import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn, userEvent, expect, within } from "storybook/test";
import AddNoveltyModal from "./AddNoveltyModal.view";

const meta = {
  id: "certified-features-logbook-components-add-novelty-modal",
  title: "Design System/features/logbook/components/Add/Novelty/Modal",
  component: AddNoveltyModal,
  args: {
    isOpen: true,
    onClose: fn(),
    isEditing: false,
    values: { annotation: "Entrega de turno realizada", time: "08:30" },
    getError: () => undefined,
    handleAnnotationChange: fn(),
    handleTimeChange: fn(),
    isTimePickerOpen: false,
    openTimePicker: fn(),
    closeTimePicker: fn(),
    isSubmitting: false,
    formProps: {
      id: "novelty-story",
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
        component: "Archivo certificado: src/features/logbook/components/AddNoveltyModal.view.tsx",
      },
    },
  },
} satisfies Meta<typeof AddNoveltyModal>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

export const EditingEntry: Story = {
  args: {
    isEditing: true,
    values: { annotation: "Relevo sin novedades críticas", time: "20:00" },
  },
};

/** La edición expone el borrado a la izquierda de la fila de acciones, solo icono. */
export const EditingEntryRequestsDeletion: Story = {
  args: {
    isEditing: true,
    onRequestDelete: fn(),
    values: { annotation: "Relevo sin novedades críticas", time: "20:00" },
  },
  play: async ({ canvasElement, args }) => {
    // CinematicModal vuela en portal a body: el scope es todo el documento.
    const modal = within(canvasElement.ownerDocument.body);
    await userEvent.click(modal.getByRole("button", { name: "Eliminar novedad" }));
    await expect(args.onRequestDelete).toHaveBeenCalled();
  },
};

export const SubmittingWithError: Story = {
  args: {
    isSubmitting: true,
    getError: (field?: string) =>
      field === "annotation" ? "La anotación no puede estar vacía." : undefined,
  },
};
