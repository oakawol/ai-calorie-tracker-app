export type HealthProviderId = 'apple-health' | 'health-connect' | 'phone';
export interface HealthProvider {
  id: HealthProviderId;
  name: string;
  method: string;
  data: string[];
  status: 'available' | 'not-enabled';
  statusLabel: string;
  detail: string;
}
export const HEALTH_PROVIDERS: HealthProvider[] = [
  { id: 'apple-health', name: 'Apple Health', method: 'Native iOS permission', data: ['Steps', 'Active energy', 'Weight', 'Recovery', 'Nutrition'], status: 'available', statusLabel: 'Available on iOS', detail: 'Connect below. Sync runs automatically when the app opens or returns to the foreground.' },
  { id: 'health-connect', name: 'Health Connect', method: 'Native Android permission', data: ['Steps', 'Active calories', 'Weight', 'Recovery', 'Nutrition'], status: 'available', statusLabel: 'Available on Android', detail: 'Connect below. Google Fit data can arrive through Health Connect. Sync runs automatically when the app opens or returns to the foreground.' },
  { id: 'phone', name: 'Track with phone', method: 'On device motion', data: ['Steps'], status: 'not-enabled', statusLabel: 'Not enabled', detail: 'Phone step tracking is not switched on in this build. Connected health steps still show in Progress.' },
];
