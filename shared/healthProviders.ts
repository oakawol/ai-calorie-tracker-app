export type HealthProviderId = 'apple-health' | 'health-connect' | 'fitbit' | 'garmin' | 'samsung-health';
export interface HealthProvider {
  id: HealthProviderId;
  name: string;
  method: string;
  data: string[];
  status: 'available' | 'needs-native-build' | 'needs-credentials' | 'needs-partner-approval';
  statusLabel: string;
  detail: string;
}
export const HEALTH_PROVIDERS: HealthProvider[] = [
  { id: 'apple-health', name: 'Apple Health', method: 'Native iOS permission', data: ['Steps', 'Active energy', 'Weight', 'Sleep', 'Workouts', 'Nutrition'], status: 'available', statusLabel: 'Available on iOS', detail: 'Connect below. Sync runs automatically when the app opens or returns to the foreground.' },
  { id: 'health-connect', name: 'Health Connect', method: 'Native Android permission', data: ['Steps', 'Weight', 'Sleep', 'Workouts', 'Nutrition'], status: 'needs-native-build', statusLabel: 'Android build needed', detail: 'This is the right Android route for Samsung Health and many watch apps. It needs the Health Connect native module and Android permissions in the Android build before it can connect.' },
  { id: 'samsung-health', name: 'Samsung Health', method: 'Through Health Connect', data: ['Steps', 'Weight', 'Sleep', 'Workouts'], status: 'needs-native-build', statusLabel: 'Via Health Connect', detail: 'Samsung Health can share into Health Connect. Direct Samsung partner access is not configured.' },
  { id: 'fitbit', name: 'Fitbit', method: 'Fitbit OAuth', data: ['Steps', 'Weight', 'Sleep', 'Workouts'], status: 'needs-credentials', statusLabel: 'Credentials needed', detail: 'Fitbit needs a registered OAuth app and a secure server callback. No Fitbit client credentials are configured yet, so this cannot honestly connect.' },
  { id: 'garmin', name: 'Garmin', method: 'Garmin partner API', data: ['Steps', 'Weight', 'Sleep', 'Workouts'], status: 'needs-partner-approval', statusLabel: 'Partner approval needed', detail: 'Garmin health data needs Garmin partner program approval and server credentials. No Garmin credentials are configured yet.' },
];
