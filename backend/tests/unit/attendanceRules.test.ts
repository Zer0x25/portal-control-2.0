import { describe, it, expect } from "vitest";
import {
  excessAnomalyThresholdHours,
  autoCloseThresholdHours,
} from "../../src/domain/attendanceRules";

// Spec 141: los umbrales de exceso/auto-cierre se calculan contra la pauta.
// Sin pauta se conservan los defaults históricos (12h / 14h); con pauta nunca
// bajan de esos pisos y suman tolerancia sobre las horas programadas.
describe("attendanceRules thresholds (spec 141)", () => {
  it("sin pauta conserva los defaults históricos", () => {
    expect(excessAnomalyThresholdHours(null)).toBe(12);
    expect(autoCloseThresholdHours(null)).toBe(14);
    expect(excessAnomalyThresholdHours(undefined)).toBe(12);
    expect(autoCloseThresholdHours(undefined)).toBe(14);
  });

  it("con pauta de 8h no baja de los pisos históricos", () => {
    expect(excessAnomalyThresholdHours(8)).toBe(12);
    expect(autoCloseThresholdHours(8)).toBe(14);
  });

  it("turno nocturno de 12h suma tolerancia sobre la pauta", () => {
    expect(excessAnomalyThresholdHours(12)).toBe(14);
    expect(autoCloseThresholdHours(12)).toBe(16);
  });

  it("pautas largas escalan proporcionalmente", () => {
    expect(excessAnomalyThresholdHours(16)).toBe(18);
    expect(autoCloseThresholdHours(16)).toBe(20);
  });
});
