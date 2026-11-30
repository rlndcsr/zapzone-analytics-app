import {
  ModuleHubScreen,
  type HubModule,
  type HubQuickLink,
} from "../../components/ui/ModuleHub";

/** One-tap actions: each opens its own screen. */
const QUICK_LINKS: HubQuickLink[] = [
  {
    icon: "file-text",
    label: "Package Invoices",
    route: "/payments/package-invoices",
  },
  {
    icon: "trash-2",
    label: "Deleted Payments",
    route: "/payments/deleted-payments",
  },
];

// The web sidebar's Financial section has one item, Payments. Package Invoices
// and Deleted Payments stay one tap away in the Shortcuts row above.
const MODULES: HubModule[] = [
  {
    icon: "credit-card",
    title: "Payments",
    description:
      "Every payment transaction, with status, refunds and invoices at a glance.",
    tags: ["Transactions", "Filters", "Export CSV"],
    accent: "#0644C7",
    route: "/payments/payments",
  },
];

// The Financial module hub, same design as the other modules. The payment list
// stays at /payments/payments because notifications link there with ?openId.
const PaymentsHub = () => (
  <ModuleHubScreen
    title="Financial"
    heading="What would you like to do?"
    intro="Keep track of every payment, from today's transactions to invoices and deleted records."
    quickLinks={QUICK_LINKS}
    modules={MODULES}
  />
);

export default PaymentsHub;
