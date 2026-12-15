import AsyncStorage from '@react-native-async-storage/async-storage';
import { NAVBAR_ANIMATIONS, nextNavbarAnimation, type NavbarAnimation } from './navbarAnimations';
type Listener = (immersive: boolean, animation: NavbarAnimation) => void;
const LAST_KEY = 'reshape.chatTransition.lastAnimation.v2';
let immersive = false;
let animation: NavbarAnimation = 'shatter';
let last: NavbarAnimation | null = null;
let primed = false;
const listeners = new Set<Listener>();
export function primeChatTransitionAnimation(): void {
  if (primed) return;
  primed = true;
  void AsyncStorage.getItem(LAST_KEY).then(saved => {
    if (saved && (NAVBAR_ANIMATIONS as readonly string[]).includes(saved)) last = saved as NavbarAnimation;
  }).catch(() => undefined);
}
export function getChatTransitionAnimation(): NavbarAnimation { return animation; }
export function setChatImmersive(next: boolean): void {
  primeChatTransitionAnimation();
  if (next && !immersive) {
    animation = nextNavbarAnimation(last);
    last = animation;
    void AsyncStorage.setItem(LAST_KEY, animation).catch(() => undefined);
  }
  if (immersive === next) return;
  immersive = next;
  for (const listener of listeners) listener(next, animation);
}
export function subscribeChatImmersive(listener: Listener): () => void {
  primeChatTransitionAnimation();
  listeners.add(listener);
  listener(immersive, animation);
  return () => { listeners.delete(listener); };
}
