import { describe, expect, it } from "vitest";
import { businessDayOnOrBefore, isBusinessDay } from "@/lib/finance";

describe("días hábiles (Luz del Sur paga el día hábil anterior)", () => {
  it("sábado 5 dic 2026 → viernes 4", () => {
    expect(businessDayOnOrBefore("2026-12-05")).toBe("2026-12-04");
  });
  it("domingo 20 dic 2026 → viernes 18", () => {
    expect(businessDayOnOrBefore("2026-12-20")).toBe("2026-12-18");
  });
  it("un día hábil se queda igual", () => {
    expect(businessDayOnOrBefore("2026-11-20")).toBe("2026-11-20");
  });
  it("feriado lunes → viernes anterior", () => {
    expect(isBusinessDay("2027-04-05", ["2027-04-05"])).toBe(false);
    expect(businessDayOnOrBefore("2027-04-05", ["2027-04-05"])).toBe("2027-04-02");
  });
  it("jueves y viernes santo seguidos de fin de semana", () => {
    expect(businessDayOnOrBefore("2026-04-05", ["2026-04-02", "2026-04-03"])).toBe("2026-04-01");
  });
});
