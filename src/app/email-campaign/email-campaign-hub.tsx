import {
  ModuleHubScreen,
  type HubModule,
  type HubQuickLink,
} from "../../components/ui/ModuleHub";

/** One-tap jumps to the create screens (same as their in-screen buttons). */
const QUICK_LINKS: HubQuickLink[] = [
  {
    icon: "send",
    label: "Create Campaign",
    route: "/email-campaign/create-campaign",
  },
  {
    icon: "file-plus",
    label: "Create Template",
    route: "/email-campaign/create-template",
  },
  {
    icon: "bell",
    label: "Create Notification",
    route: "/email-campaign/create-notification",
  },
];

// Same items, names and order as the web sidebar's Communication section.
const MODULES: HubModule[] = [
  {
    icon: "mail",
    title: "Email Templates",
    description: "Reusable emails you can send again and again.",
    tags: ["Reusable", "Merge fields"],
    accent: "#059669",
    route: "/email-campaign/email-templates",
  },
  {
    icon: "file-plus",
    title: "Create Template",
    description: "Write a new reusable email with merge fields.",
    tags: ["New template", "Merge fields"],
    accent: "#0891B2",
    route: "/email-campaign/create-template",
  },
  {
    icon: "send",
    title: "Campaigns",
    description:
      "Bulk emails to customers and staff, with delivery stats at a glance.",
    tags: ["Campaigns", "Delivery", "Filters"],
    accent: "#0644C7",
    route: "/email-campaign/campaigns",
  },
  {
    icon: "plus",
    title: "Create Campaign",
    description: "Send a new email to customers or staff.",
    tags: ["New campaign", "Recipients"],
    accent: "#0F766E",
    route: "/email-campaign/create-campaign",
  },
  {
    icon: "bell",
    title: "Email Notifications",
    description: "Automated booking and payment emails.",
    tags: ["Automated", "Bookings"],
    accent: "#D97706",
    route: "/email-campaign/email-notification",
  },
  {
    icon: "plus-circle",
    title: "Create Notification",
    description: "Set up a new automated email.",
    tags: ["New notification", "Automated"],
    accent: "#DB2777",
    route: "/email-campaign/create-notification",
  },
  {
    icon: "message-square",
    title: "SMS Notifications",
    description: "Automated texts for parties, attractions and events.",
    tags: ["Text messages", "Automated"],
    accent: "#7C3AED",
    route: "/email-campaign/sms-notifications",
  },
];

// The Communication module hub (the web sidebar's Communication section), same
// design as the other modules. The campaign list stays at
// /email-campaign/campaigns.
const EmailCampaignHub = () => (
  <ModuleHubScreen
    title="Communication"
    heading="What would you like to do?"
    intro="Reach your guests by email and text, from one-off campaigns to automated notifications."
    quickLinks={QUICK_LINKS}
    modules={MODULES}
  />
);

export default EmailCampaignHub;
