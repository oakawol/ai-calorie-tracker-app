import React from 'react';
import RivePlayer, { hasRiveNativePlayer } from './RivePlayer';

// Interactive message input Rive supplied by the app owner. The native
// composer keeps text, keyboard, reply, edit, attachment, recording and
// sending state. Rive only animates the clip, mic, send, trash and voice
// waveform moments. Older native builds keep the static icons.
const COMPOSER_RIVE = require('../assets/rive/message-input.riv');

export type ComposerRiveKind = 'clip' | 'trash' | 'mic' | 'send' | 'waveform';

const ARTBOARDS: Record<ComposerRiveKind, { artboard: string; stateMachine: string; trigger?: string }> = {
  clip: { artboard: 'Ico left', stateMachine: 'Ico left' },
  trash: { artboard: 'Ico left', stateMachine: 'Ico left', trigger: 'Left click' },
  mic: { artboard: 'Ico right', stateMachine: 'State Machine 1' },
  send: { artboard: 'Ico right', stateMachine: 'State Machine 1', trigger: 'Activation message' },
  waveform: { artboard: 'Voice lines', stateMachine: 'State Machine 1' },
};

export default React.memo(function ChatComposerRiveIcon({
  kind,
  size = 34,
  width,
  height,
  active = true,
  pressSignal = 0,
  fallback,
}: {
  kind: ComposerRiveKind;
  size?: number;
  width?: number;
  height?: number;
  active?: boolean;
  pressSignal?: number;
  fallback: React.ReactNode;
}) {
  if (!hasRiveNativePlayer()) return <>{fallback}</>;
  const spec = ARTBOARDS[kind];
  return (
    <RivePlayer
      key={`${kind}:${pressSignal}`}
      source={COMPOSER_RIVE}
      width={width ?? size}
      height={height ?? size}
      active={active}
      artboardName={spec.artboard}
      stateMachineName={spec.stateMachine}
      triggerName={spec.trigger}
      triggerSignal={pressSignal}
      fallback={fallback}
    />
  );
});
