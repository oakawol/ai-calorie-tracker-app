# Store listing and health declarations

Owner choices recorded 2026-12-15.

## Categories

- Primary: Health and Fitness
- Secondary: Food and Drink
- Age rating target: 13 plus
- Android has no health value for application category in AAPT. Health classification comes from Health Connect permissions and the Play health declaration.
- iOS category type: public.app-category.healthcare-fitness

The secondary category and age rating are set in App Store Connect and
Google Play Console. They cannot be fully controlled from this repo.

## Health data used

Steps. Weight. Sleep. Nutrition. Water. Active calories. Body
measurements. Distance and walking exercise sessions for steps detail.

Health data syncs only to the signed in user account so the diary stays
consistent across devices. Health data is never used for advertising.
There are no ads and no ad tracking identifiers.

Background sync runs only as each system allows. Android uses Health
Connect background read permission when granted. iOS uses HealthKit
background delivery when granted. The system may delay or skip wake ups.

## Notifications

Health reminders and step milestones use the oakawol-health category and
their own Android channels. Chat messages use the oakawol-chat category
and a separate Android channel. Users can control them separately in
system settings.

## Widgets

Home screen widgets on Android and iOS. Lock screen accessory widgets on
iOS in circular rectangular and inline families.

## Console work still required

- App Store Connect: primary Health and Fitness. Secondary Food and
  Drink. Age rating questionnaire for 13 plus. HealthKit capability on
  the App ID. Privacy nutrition labels matching the data above.
- Google Play Console: Health and Fitness category. Health apps
  declaration for Health Connect data types. Data safety form matching
  account sync only and never ads. Target audience 13 plus.
