import React from 'react';
import { loadTabScreen } from '../../client/tabModules';

export default function LogRoute() {
  const Screen = loadTabScreen('log');
  return <Screen />;
}
