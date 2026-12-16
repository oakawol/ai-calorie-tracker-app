// Minimal shapes for optional native modules.
// They let older binaries receive this code by OTA safely.
// Runtime guards check the native side before any import runs.
declare module 'expo-media-library' {
  export interface PermissionResponse {
    granted: boolean;
    canAskAgain: boolean;
    status: string;
  }
  export function requestPermissionsAsync(writeOnly?: boolean, granularPermissions?: string[]): Promise<PermissionResponse>;
  export function getPermissionsAsync(writeOnly?: boolean, granularPermissions?: string[]): Promise<PermissionResponse>;
  export function saveToLibraryAsync(localUri: string): Promise<void>;
}

declare module 'expo-sharing' {
  export interface SharingOptions {
    mimeType?: string;
    dialogTitle?: string;
    UTI?: string;
  }
  export function isAvailableAsync(): Promise<boolean>;
  export function shareAsync(url: string, options?: SharingOptions): Promise<void>;
}

declare module 'expo-clipboard' {
  export function setStringAsync(text: string): Promise<boolean>;
  export function setImageAsync(base64Image: string): Promise<void>;
}
