/**
 * The VisionCamera packages are required lazily inside a try block in
 * FaceLensCamera.tsx so older binaries without the native code keep
 * working over the air. They are typed loosely on purpose: the wrapper
 * validates the shape it uses at runtime before touching anything.
 */
declare module 'react-native-vision-camera' {
  const value: Record<string, unknown>;
  export = value;
}

declare module 'react-native-vision-camera-face-detector' {
  const value: Record<string, unknown>;
  export = value;
}
