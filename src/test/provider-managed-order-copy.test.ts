import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const delivery = readFixture("../features/orders/DeliveryProtocol.tsx");
const contract = readFixture("../features/orders/ContractControls.tsx");
const orderPages = readFixture("../features/orders/pages.tsx");
const createOrder = readFixture("../features/buyer/CreateOrderPage.tsx");
const inspection = readFixture("../shared/inspection.ts");

describe("provider-managed order settlement copy", () => {
  it("attributes live holds and releases to the payment provider", () => {
    expect(inspection).toContain("In live mode, the payment provider holds the order payment");
    expect(inspection).toContain("In live mode, the payment provider releases the order payment");
    expect(delivery).toContain("the payment provider holds the order payment");
    expect(delivery).toContain("the payment provider's release of the order payment");
    expect(delivery).not.toContain("Funds are held until the window closes");
  });

  it("uses order and provider status language for receipt and disputes", () => {
    expect(delivery).toContain("The provider release was recorded.");
    expect(orderPages).toContain("The order is marked as disputed while a mediator reviews the case.");
    expect(orderPages).toContain("In live mode, the payment provider will not release the seller payment");
    expect(orderPages).not.toContain("The funds are on hold");
  });

  it("removes legacy wallet and provider implementation wording from customer order instructions", () => {
    expect(contract).not.toContain("TES has retired wallet-based delivery-fee collection");
    expect(contract).not.toContain("old TES virtual account");
    expect(contract).toContain("TES-funded delivery is not enabled. The buyer and seller must agree on who pays this fee before shipping.");
    expect(createOrder).not.toContain("EscrowPay bank-transfer checkout");
    expect(createOrder).toContain("No transporter payout is included in this checkout.");
  });
});
