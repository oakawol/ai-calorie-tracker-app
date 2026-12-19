import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useNutritionPick } from '../src/store';
import { reconcileVideoUploads } from '../src/lib/videoUploadQueue';

export default function VideoUploadBridge() {
  const nutrition = useNutritionPick(['user']);
  const accountId = nutrition.user?.id ?? '';

  useEffect(() => {
    if (!accountId) return;
    void reconcileVideoUploads(accountId);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void reconcileVideoUploads(accountId);
    });
    return () => subscription.remove();
  }, [accountId]);

  return null;
}
