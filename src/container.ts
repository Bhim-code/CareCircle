import { env, isApiConfigured } from './config/env';
import { Platform } from 'react-native';
import type { IBrandingService } from './domain/services/IBrandingService';
import type { IBrandingStore } from './domain/services/IBrandingStore';
import type { ILastClientStore } from './domain/services/ILastClientStore';
import type { IThemeStore } from './domain/services/IThemeStore';
import type { IAlarmScheduler } from './domain/services/IAlarmScheduler';
import type { IAuthService } from './domain/services/IAuthService';
import type { ICareLinkService } from './domain/services/ICareLinkService';
import type { ICareTaskService } from './domain/services/ICareTaskService';
import type { IFilePicker } from './domain/services/IFilePicker';
import type { IDevControls } from './domain/services/IDevControls';
import type { IHealthRecordService } from './domain/services/IHealthRecordService';
import type { IMedicineService } from './domain/services/IMedicineService';
import type { IPreferencesStore } from './domain/services/IPreferencesStore';
import type { IAccessLogService } from './domain/services/IAccessLogService';
import type { INotificationService } from './domain/services/INotificationService';
import type { ILiveUpdates } from './domain/services/ILiveUpdates';
import type { ICaregiverDoseService } from './domain/services/ICaregiverDoseService';
import type { ISignatureService } from './domain/services/ISignatureService';
import type { IShiftNoteService } from './domain/services/IShiftNoteService';
import { DemoShiftNoteService } from './infrastructure/demo/DemoShiftNoteService';
import { EmptyShiftNoteService } from './infrastructure/empty/EmptyShiftNoteService';
import { HttpShiftNoteService } from './infrastructure/http/HttpShiftNoteService';
import type { IPushEvents } from './domain/services/IPushEvents';
import type { IPreferencesSync } from './domain/services/IPreferencesSync';
import type { IProfileService } from './domain/services/IProfileService';
import type { IRecordEntryService } from './domain/services/IRecordEntryService';
import type { IReminderService } from './domain/services/IReminderService';
import { DevModeAuthService } from './infrastructure/dev/DevModeAuthService';
import { DEMO_ACCOUNTS, DemoAuthService, type DemoAccount } from './infrastructure/demo/DemoAuthService';
import { DemoProfileService } from './infrastructure/demo/DemoProfileService';
import { DemoCareLinkService } from './infrastructure/demo/DemoCareLinkService';
import { DemoCareTaskService } from './infrastructure/demo/DemoCareTaskService';
import { DemoHealthRecordService } from './infrastructure/demo/DemoHealthRecordService';
import { DemoMedicineService } from './infrastructure/demo/DemoMedicineService';
import { DemoRecordEntryService } from './infrastructure/demo/DemoRecordEntryService';
import { DemoReminderService } from './infrastructure/demo/DemoReminderService';
import { xhrFetch } from './infrastructure/http/xhrFetch';
import { ExpoFilePicker } from './infrastructure/device/ExpoFilePicker';
import { NotifyKitAlarmScheduler } from './infrastructure/notifications/NotifyKitAlarmScheduler';
import { NoopAlarmScheduler } from './infrastructure/notifications/NoopAlarmScheduler';
import { DemoAccessLogService } from './infrastructure/demo/DemoAccessLogService';
import { EmptyAccessLogService } from './infrastructure/empty/EmptyAccessLogService';
import { HttpAccessLogService } from './infrastructure/http/HttpAccessLogService';
import { HttpNotificationService } from './infrastructure/http/HttpNotificationService';
import { HttpLiveUpdates } from './infrastructure/http/HttpLiveUpdates';
import { EmptyLiveUpdates } from './infrastructure/http/EmptyLiveUpdates';
import { DemoNotificationService } from './infrastructure/demo/DemoNotificationService';
import { EmptyNotificationService } from './infrastructure/empty/EmptyNotificationService';
import { DemoCaregiverDoseService } from './infrastructure/demo/DemoCaregiverDoseService';
import { DemoSignatureService } from './infrastructure/demo/DemoSignatureService';
import { EmptySignatureService } from './infrastructure/empty/EmptySignatureService';
import { HttpSignatureService } from './infrastructure/http/HttpSignatureService';
import { EmptyCaregiverDoseService } from './infrastructure/empty/EmptyCaregiverDoseService';
import { HttpCaregiverDoseService } from './infrastructure/http/HttpCaregiverDoseService';
import { ExpoPushEvents } from './infrastructure/notifications/ExpoPushEvents';
import { ExpoPushTokenSource } from './infrastructure/notifications/ExpoPushTokenSource';
import { AsyncPushTokenStore } from './infrastructure/storage/AsyncPushTokenStore';
import { HttpPushTokenService } from './infrastructure/http/HttpPushTokenService';
import { registerPush, unregisterPush, type PushStatus } from './application/pushRegistration';
import { AsyncBrandingStore } from './infrastructure/storage/AsyncBrandingStore';
import { AsyncThemeStore } from './infrastructure/storage/AsyncThemeStore';
import { AsyncLastClientStore } from './infrastructure/storage/AsyncLastClientStore';
import { HttpBrandingService } from './infrastructure/http/HttpBrandingService';
import { AsyncPreferencesStore } from './infrastructure/storage/AsyncPreferencesStore';
import { ApiClient } from './infrastructure/http/ApiClient';
import { HttpAuthService } from './infrastructure/http/HttpAuthService';
import { HttpPreferencesSync } from './infrastructure/http/HttpPreferencesSync';
import { HttpProfileService } from './infrastructure/http/HttpProfileService';
import { HttpCareLinkService } from './infrastructure/http/HttpCareLinkService';
import { HttpCareTaskService } from './infrastructure/http/HttpCareTaskService';
import { HttpHealthRecordService } from './infrastructure/http/HttpHealthRecordService';
import { appendWebFile, appendWebPhoto } from './infrastructure/http/webFiles';
import { HttpRecordEntryService } from './infrastructure/http/HttpRecordEntryService';
import { HttpMedicineService } from './infrastructure/http/HttpMedicineService';
import { HttpReminderService } from './infrastructure/http/HttpReminderService';
import { TokenStore } from './infrastructure/http/TokenStore';
import { AsyncSessionStorage } from './infrastructure/storage/AsyncSessionStorage';
import { EmptyCareLinkService } from './infrastructure/empty/EmptyCareLinkService';
import { EmptyCareTaskService } from './infrastructure/empty/EmptyCareTaskService';
import { EmptyMedicineService } from './infrastructure/empty/EmptyMedicineService';
import { EmptyRecordEntryService } from './infrastructure/empty/EmptyRecordEntryService';
import { EmptyReminderService } from './infrastructure/empty/EmptyReminderService';
import { EmptyHealthRecordService } from './infrastructure/empty/EmptyHealthRecordService';

export interface Container {
  readonly authService: IAuthService;
  /** True when running on the in-memory backend. Always false in release builds. */
  readonly isDemo: boolean;
  readonly demoAccounts: readonly DemoAccount[];
  /** Present only in development builds. Always null in release builds. */
  readonly devControls: IDevControls | null;
  /** Stops notifications from the server to this phone. Null when there is nothing to stop. */
  readonly beforeSignOut: ((userId: string) => Promise<void>) | null;
}

/** True when the in-memory demo backend should be used. Never true in a release build. */
function shouldUseDemo(): boolean {
  return __DEV__ && (env.demoMode || !isApiConfigured);
}

/**
 * The one place that decides which concrete classes the app uses.
 * Everything else depends on interfaces and receives these objects.
 *
 * The demo backend is only ever chosen in development builds (__DEV__),
 * so a release build can never fall back to it by accident.
 */
export function createContainer(): Container {
  const useDemo = shouldUseDemo();

  let authService: IAuthService;
  if (useDemo) {
    authService = new DemoAuthService();
  } else if (isApiConfigured) {
    // The CareCircle backend (backend/).
    authService = new HttpAuthService(createApiClient());
  } else {
    throw new Error('Missing EXPO_PUBLIC_API_URL (the CareCircle backend). See .env.example.');
  }

  // Dev mode wraps whichever service was chosen. Release builds skip it entirely.
  let devControls: IDevControls | null = null;
  if (__DEV__) {
    const wrapped = new DevModeAuthService(authService);
    authService = wrapped;
    devControls = wrapped;
  }

  return {
    authService,
    isDemo: useDemo,
    demoAccounts: useDemo ? DEMO_ACCOUNTS : [],
    devControls,
    beforeSignOut: (userId) => createPushRegistry()?.unregister(userId) ?? Promise.resolve(),
  };
}

/**
 * Where the app asks for the current CareCircle logo (GET /branding, no sign-in). Null in demo
 * mode or with no backend address, where the logo built into the app is used.
 */
export function createBrandingService(): IBrandingService | null {
  if (shouldUseDemo() || !isApiConfigured) return null;
  return new HttpBrandingService(createApiClient(), BRANDING_TIMEOUT_MS);
}

/** Keeps the last logo address on the phone, so the next start can show it with no network. */
export function createBrandingStore(): IBrandingStore {
  return new AsyncBrandingStore();
}

/** Where the person's light or dark choice is kept. */
export function createThemeStore(): IThemeStore {
  return new AsyncThemeStore();
}

/** Where the Health records screen remembers the last client a caregiver chose. */
export function createLastClientStore(): ILastClientStore {
  return new AsyncLastClientStore();
}

/** The logo is not worth a long wait: the app shows the saved or built-in logo meanwhile. */
const BRANDING_TIMEOUT_MS = 8_000;

/**
 * Per-person settings (larger text, notification choices) are kept on the device.
 * Built separately from the main container because only the signed-in part of
 * the app needs them.
 */
export function createPreferencesStore(): IPreferencesStore {
  return new AsyncPreferencesStore();
}

/**
 * Where the settings that should follow the person to a new phone are kept: the CareCircle
 * backend when its address is set. Null in demo mode or with no backend, where settings
 * stay on the phone only.
 */
export function createPreferencesSync(): IPreferencesSync | null {
  if (shouldUseDemo() || !isApiConfigured) return null;
  return new HttpPreferencesSync(createApiClient());
}

/** What the app does to be sent notifications from the server. */
export interface PushRegistry {
  /** Gives the server this phone's token (when the person has allowed notifications). */
  register(userId: string): Promise<PushStatus>;
  /** Takes the token back, so the phone stops getting this person's notifications. */
  unregister(userId: string): Promise<void>;
}

/**
 * Notifications from the server (such as "time for your medicine") need the backend. Null in
 * demo mode or with no backend address, where there is nothing to register with.
 */
let pushRegistry: PushRegistry | null | undefined;
export function createPushRegistry(): PushRegistry | null {
  if (pushRegistry === undefined) pushRegistry = buildPushRegistry();
  return pushRegistry;
}

function buildPushRegistry(): PushRegistry | null {
  if (shouldUseDemo() || !isApiConfigured) return null;
  const deps = {
    source: new ExpoPushTokenSource(),
    server: new HttpPushTokenService(createApiClient()),
    store: new AsyncPushTokenStore(),
  };
  return {
    register: (userId) => registerPush(deps, userId),
    unregister: (userId) => unregisterPush(deps, userId),
  };
}

/** What happens when a notification from the server is tapped. */
export function createPushEvents(): IPushEvents {
  return new ExpoPushEvents();
}

/** Changing the person's own details (their name). */
export function createProfileService(): IProfileService | null {
  if (shouldUseDemo()) return new DemoProfileService();
  if (isApiConfigured) return new HttpProfileService(createApiClient());
  return null;
}

/**
 * Reminders follow the same choice as the rest of the app: made-up demo
 * reminders in development, the CareCircle backend when its address is set,
 * otherwise nothing (an empty list).
 */
export function createReminderService(): IReminderService {
  if (shouldUseDemo()) return new DemoReminderService(300, sharedDemoMedicines());
  if (isApiConfigured) {
    return new HttpReminderService(createApiClient());
  }
  return new EmptyReminderService();
}

/** Shift notes: kept in memory in development, the backend when its address is set, otherwise nothing. */
export function createShiftNoteService(): IShiftNoteService {
  if (shouldUseDemo()) return new DemoShiftNoteService();
  if (isApiConfigured) return new HttpShiftNoteService(createApiClient());
  return new EmptyShiftNoteService();
}

/** The person's initials and signature: kept in memory in development, the backend when its address is set, otherwise nothing. */
export function createSignatureService(): ISignatureService {
  if (shouldUseDemo()) return new DemoSignatureService();
  if (isApiConfigured) return new HttpSignatureService(createApiClient());
  return new EmptySignatureService();
}

/** A caregiver's view of their patients' doses: made-up in development, the backend when its address is set. */
export function createCaregiverDoseService(): ICaregiverDoseService {
  if (shouldUseDemo()) return new DemoCaregiverDoseService();
  if (isApiConfigured) return new HttpCaregiverDoseService(createApiClient());
  return new EmptyCaregiverDoseService();
}

let demoMedicines: DemoMedicineService | null = null;

/** In demo mode the reminders and the medicines must share one list, so adding a medicine adds its doses. */
function sharedDemoMedicines(): DemoMedicineService {
  demoMedicines ??= new DemoMedicineService();
  return demoMedicines;
}

/**
 * Medicines make the same choice: made-up demo medicines in development, the
 * CareCircle backend when its address is set, otherwise nothing.
 */
export function createMedicineService(): IMedicineService {
  if (shouldUseDemo()) return sharedDemoMedicines();
  if (isApiConfigured) return new HttpMedicineService(createApiClient());
  return new EmptyMedicineService();
}

/**
 * Care links (who looks after whom) make the same choice: made-up demo links in
 * development, the CareCircle backend when its address is set, otherwise nothing.
 */
export function createCareLinkService(): ICareLinkService {
  if (shouldUseDemo()) return new DemoCareLinkService();
  if (isApiConfigured) return new HttpCareLinkService(createApiClient());
  return new EmptyCareLinkService();
}

/** Who has viewed a patient's records: made-up views in development, the backend when its address is set. */
export function createAccessLogService(): IAccessLogService {
  if (shouldUseDemo()) return new DemoAccessLogService();
  if (isApiConfigured) return new HttpAccessLogService(createApiClient());
  return new EmptyAccessLogService();
}

/** The person's notifications: made-up ones in development, the backend when its address is set, otherwise none. */
export function createNotificationService(): INotificationService {
  if (shouldUseDemo()) return new DemoNotificationService();
  if (isApiConfigured) return new HttpNotificationService(createApiClient());
  return new EmptyNotificationService();
}

/** The live line that says when something changed: only the backend has one. */
export function createLiveUpdates(): ILiveUpdates {
  if (shouldUseDemo() || !isApiConfigured) return new EmptyLiveUpdates();
  return new HttpLiveUpdates(createApiClient());
}

/**
 * Daily care tasks make the same choice: made-up demo tasks in development, the
 * CareCircle backend when its address is set, otherwise nothing.
 */
export function createCareTaskService(): ICareTaskService {
  if (shouldUseDemo()) return new DemoCareTaskService();
  if (isApiConfigured) return new HttpCareTaskService(createApiClient());
  return new EmptyCareTaskService();
}

/**
 * Health documents make the same choice: made-up demo documents in development,
 * the CareCircle backend when its address is set, otherwise nothing.
 */
export function createHealthRecordService(): IHealthRecordService {
  if (shouldUseDemo()) return new DemoHealthRecordService();
  // In a browser the chosen file must be read and sent as real bytes; the phone sends the file's address.
  if (isApiConfigured) return Platform.OS === 'web' ? new HttpHealthRecordService(createApiClient(), appendWebFile) : new HttpHealthRecordService(createApiClient());
  return new EmptyHealthRecordService();
}

/** Taking or choosing a photo, and choosing a PDF, on the phone. */
export function createFilePicker(): IFilePicker {
  return new ExpoFilePicker();
}

/**
 * Written records (incidents, medical, behavioural, medication notes) make the
 * same choice: made-up demo entries in development, the CareCircle backend when
 * its address is set, otherwise nothing.
 */
export function createRecordEntryService(): IRecordEntryService {
  if (shouldUseDemo()) return new DemoRecordEntryService();
  if (isApiConfigured) return Platform.OS === 'web' ? new HttpRecordEntryService(createApiClient(), appendWebPhoto) : new HttpRecordEntryService(createApiClient());
  return new EmptyRecordEntryService();
}

/**
 * Alarms are set on the phone itself. The web has no such thing, so it gets a
 * scheduler that does nothing.
 */
export function createAlarmScheduler(): IAlarmScheduler {
  return Platform.OS === 'web' ? new NoopAlarmScheduler() : new NotifyKitAlarmScheduler();
}

let sharedApiClient: ApiClient | null = null;

/**
 * The one connection to the CareCircle backend. Every service that talks to the
 * backend gets this same object, because it makes sure only one token renewal runs
 * at a time. Use `api.onSessionExpired(...)` to react when the sign-in ends.
 */
export function createApiClient(): ApiClient {
  if (!isApiConfigured) {
    throw new Error('Missing EXPO_PUBLIC_API_URL, the address of the backend. See .env.example.');
  }
  if (!sharedApiClient) {
    sharedApiClient = new ApiClient({
      baseUrl: env.apiUrl,
      tokens: new TokenStore(new AsyncSessionStorage()),
      // Expo's fetch cannot send a file from the phone, so uploads use XMLHttpRequest there.
      upload: Platform.OS === 'web' ? undefined : xhrFetch,
    });
  }
  return sharedApiClient;
}
