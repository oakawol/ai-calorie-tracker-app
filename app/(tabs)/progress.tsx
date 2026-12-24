import React from 'react';
import { loadTabScreen } from '../../client/tabModules';

export default function ProgressRoute() {
  const Screen = loadTabScreen('progress');
  return <Screen />;
}
