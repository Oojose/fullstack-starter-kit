import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AnchorHTMLAttributes, ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  role: "buyer" as string,
  navigate: vi.fn(),
  listForBuyer: vi.fn(),
  listRequests: vi.fn(),
  listForSeller: vi.fn(),
  listForAgent: vi.fn(),
  listOffers: vi.fn(),
  listDealsForAgent: vi.fn(),
  listNotifications: vi.fn(),
  listPayments: vi.fn(),
  getWallet: vi.fn(),
  listSourcing: vi.fn(),
  listBroadcastFeed: vi.fn(),
}));

vi.mock("@/lib/router-compat", () => ({
  Link: ({ to, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; children: ReactNode }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mocks.navigate,
  useParams: () => ({}),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));

vi.mock("@/lib/repositories", () => ({
  ordersRepository: {
    listForBuyer: mocks.listForBuyer,
    listRequests: mocks.listRequests,
    listForSeller: mocks.listForSeller,
    listForAgent: mocks.listForAgent,
  },
  notificationsRepository: { list: mocks.listNotifications },
  dealsRepository: { listForAgent: mocks.listDealsForAgent },
  deliveryRepository: { listOffers: mocks.listOffers },
  paymentsRepository: { listForUser: mocks.listPayments },
  walletRepository: { get: mocks.getWallet },
  sourcingRepository: { list: mocks.listSourcing },
  sourcerRepository: {},
}));

vi.mock("@/lib/repositories/broadcasts", () => ({
  broadcastsRepository: { feed: mocks.listBroadcastFeed },
}));

vi.mock("@/app/RoleContext", () => ({
  useRole: () => ({ role: mocks.role }),
}));

vi.mock("@/lib/realtime/hooks", () => ({
  useRealtimeOrders: () => {},
  useRealtimeSourcing: () => {},
}));

vi.mock("@/features/communication/PendingDealsCard", () => ({
  PendingDealsCard: () => null,
}));

vi.mock("@/components/ui/ServiceChargeNotice", () => ({
  ServiceChargeNotice: () => null,
}));

vi.mock("@/features/wallet/ReceiptsPanel", () => ({
  ReceiptsPanel: () => null,
}));

import { BuyerHomePage } from "@/features/buyer/HomePage";
import { SellerHomePage } from "@/features/seller/HomePage";
import { AgentHomePage } from "@/features/agent/HomePage";
import { SourcingListPage } from "@/features/sourcing/pages";
import { PaymentsHomePage } from "@/features/payments/pages";

function renderPage(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("reUI persona acceptance", () => {
  beforeEach(() => {
    mocks.role = "buyer";
    mocks.navigate.mockReset();
    mocks.listForBuyer.mockResolvedValue([]);
    mocks.listRequests.mockResolvedValue([]);
    mocks.listForSeller.mockResolvedValue([]);
    mocks.listForAgent.mockResolvedValue([]);
    mocks.listOffers.mockResolvedValue([]);
    mocks.listDealsForAgent.mockResolvedValue([]);
    mocks.listNotifications.mockResolvedValue([]);
    mocks.listPayments.mockResolvedValue([]);
    mocks.getWallet.mockResolvedValue({
      balances: { availableMinor: 0, reservedMinor: 0, pendingMinor: 0, withdrawnMinor: 0 },
    });
    mocks.listSourcing.mockResolvedValue({ requests: [], offeredToMe: [] });
    mocks.listBroadcastFeed.mockResolvedValue([]);
  });

  afterEach(() => cleanup());

  it("renders the Buyer workspace even when the inbox query fails", async () => {
    mocks.listNotifications.mockRejectedValueOnce(new Error("inbox unavailable"));
    renderPage(<BuyerHomePage />);

    expect(await screen.findByText("No orders yet")).toBeInTheDocument();
    expect(screen.getByText("Your next trade starts here.")).toBeInTheDocument();
    expect(screen.getByText("Inbox count unavailable. Retry from the notification notice.")).toBeInTheDocument();
  });

  it("keeps the Seller workspace usable when nearby requests fail", async () => {
    mocks.role = "seller";
    mocks.listBroadcastFeed.mockRejectedValueOnce(new Error("feed unavailable"));
    renderPage(<SellerHomePage />);

    expect(await screen.findByText("No new requests")).toBeInTheDocument();
    expect(screen.getByText("Keep your business moving.")).toBeInTheDocument();
    expect(screen.getByText("Nearby requests could not be refreshed. Your orders are still available.")).toBeInTheDocument();
  });

  it("keeps the Transporter workspace visible when one data source fails", async () => {
    mocks.role = "agent";
    mocks.listOffers.mockRejectedValueOnce(new Error("offers unavailable"));
    renderPage(<AgentHomePage />);

    expect(await screen.findByText("Every delivery, under control.")).toBeInTheDocument();
    expect(screen.getByText("Some delivery or deal information could not be loaded. Available work is still shown.")).toBeInTheDocument();
    expect(screen.getByText("Deliveries in progress")).toBeInTheDocument();
  });

  it("renders the Sourcer request workspace with an honest empty state", async () => {
    mocks.role = "sourcer";
    renderPage(<SourcingListPage />);

    expect(await screen.findByText("No requests yet")).toBeInTheDocument();
    expect(screen.getByText("Sourcing requests")).toBeInTheDocument();
  });

  it("keeps Payments read-only for historical balances and does not expose wallet actions", async () => {
    renderPage(<PaymentsHomePage />);

    expect(await screen.findByText("Historical account balances")).toBeInTheDocument();
    expect(screen.getByText(/These figures are not a new stored-value wallet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /top up|withdraw/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Live payments are not enabled/)).toBeInTheDocument();
  });
});
