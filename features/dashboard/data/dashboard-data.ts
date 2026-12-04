export type DashboardMetric = {
  title: string;
  value: number;
  change?: number;
  href?: string;
  icon:
    | 'members'
    | 'activeMembers'
    | 'newSubscriptions'
    | 'inactiveMembers'
    | 'blacklistedMembers'
    | 'displacedMembers'
    | 'vehicles'
    | 'income'
    | 'pending';
};

export type IncomeTrendPoint = {
  label: string;
  amount: number;
};

export type VehicleSegment = {
  label: string;
  count: number;
  share: number;
  color: string;
  isOther?: boolean;
};

export type BillingRecord = {
  invoice: string;
  member: string;
  service: string;
  amount: number;
  date: string;
  status: 'paid' | 'pending' | 'overdue';
};

export type CollectionItem = {
  label: string;
  amount: number;
  share: number;
};

export type DashboardAction = {
  title: string;
  detail: string;
  href: string;
  icon: 'billing' | 'members' | 'receipt' | 'report';
};

export type DashboardActivity = {
  title: string;
  detail: string;
  time: string;
  state: 'success' | 'warning' | 'info';
};

export const dashboardData = {
  quickActions: [
    { title: 'नयाँ बिल बनाउनुहोस्', detail: 'सदस्यको बिलिङ सुरु गर्नुहोस्', href: '/dashboard/billing-new', icon: 'billing' },
    { title: 'सदस्य खोज्नुहोस्', detail: 'सदस्य विवरण हेर्नुहोस्', href: '/dashboard/members', icon: 'members' },
    { title: 'रसिदहरू हेर्नुहोस्', detail: 'भुक्तानी अभिलेख जाँच्नुहोस्', href: '/dashboard/receipts', icon: 'receipt' },
    { title: 'आम्दानी प्रतिवेदन', detail: 'सङ्कलनको विवरण हेर्नुहोस्', href: '/dashboard/income-report', icon: 'report' },
  ] satisfies DashboardAction[],
};