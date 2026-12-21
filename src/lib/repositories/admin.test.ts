import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabase: { rpc },
}));

import { adminRepository } from "./admin";

describe("admin commission publishing", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
  });

  it("accepts and forwards a 0% pilot rate to the audited AAL2 RPC", async () => {
    await adminRepository.publishCommission(0, "0% pilot rate for launch");

    expect(rpc).toHaveBeenCalledWith("admin_publish_commission", {
      p_pct: 0,
      p_note: "0% pilot rate for launch",
    });
  });

  it.each([-0.01, 100.01, Number.NaN])("rejects invalid commission rate %s before calling Supabase", async (pct) => {
    await expect(adminRepository.publishCommission(pct, "invalid test")).rejects.toThrow(
      "Commission must be between 0 and 100%",
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires an audit note", async () => {
    await expect(adminRepository.publishCommission(0, "  ")).rejects.toThrow(
      "A note explaining the change is required",
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});
